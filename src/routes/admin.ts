import { Router } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, courses, registrations, users } from '../db/schema.ts';
import { recordAuditLog } from '../db/audit.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { isEmailProviderConfigured } from '../lib/email.ts';
import {
  getAssignedCourseIdsForStaff,
  getClientMeta,
  normalizePhone,
  parsePositiveInt,
  THAI_PHONE_REGEX,
} from '../lib/helpers.ts';
import type { CourseStatus, UserRole } from '../types.ts';

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2, 'กรุณากรอกชื่อ-นามสกุล').max(150),
  phone: z.string().trim().max(30).optional(),
  company: z.string().trim().max(150).optional(),
  position: z.string().trim().max(120).optional(),
  pdpaConsent: z.boolean().optional(),
});

const roleUpdateSchema = z.object({
  role: z.enum(['USER', 'STAFF', 'ADMIN', 'SUPER_ADMIN']),
});

const accountStatusSchema = z.object({
  accountStatus: z.enum(['ACTIVE', 'SUSPENDED']),
});

export const adminRouter = Router();

adminRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const user = req.currentUser!;
  res.json({ user, emailConfigured: isEmailProviderConfigured() });
});

adminRouter.patch('/me', requireAuth, async (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง' });
    return;
  }
  const current = req.currentUser!;
  const phoneNormalized =
    parsed.data.phone !== undefined
      ? parsed.data.phone
        ? normalizePhone(parsed.data.phone)
        : ''
      : current.phone;
  if (phoneNormalized && !THAI_PHONE_REGEX.test(phoneNormalized)) {
    res.status(400).json({ error: 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง (เช่น 0812345678)' });
    return;
  }

  try {
    const consentGranted = Boolean(parsed.data.pdpaConsent);
    const [updated] = await db
      .update(users)
      .set({
        fullName: parsed.data.fullName,
        phone: phoneNormalized,
        company: parsed.data.company !== undefined ? parsed.data.company : current.company,
        position: parsed.data.position !== undefined ? parsed.data.position : current.position,
        pdpaConsent: consentGranted ? true : current.pdpaConsent,
        pdpaConsentAt: consentGranted && !current.pdpaConsentAt ? new Date() : current.pdpaConsentAt,
        pdpaConsentVersion: consentGranted ? 'v1.0-2569' : current.pdpaConsentVersion,
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();

    await recordAuditLog({
      actor: updated,
      action: consentGranted && !current.pdpaConsent ? 'PDPA_CONSENT' : 'PROFILE_UPDATE',
      targetType: 'USER',
      targetId: updated.id,
      detail: 'อัปเดตข้อมูลโปรไฟล์ส่วนตัว',
      beforeData: { fullName: current.fullName, phone: current.phone, company: current.company, position: current.position },
      afterData: { fullName: updated.fullName, phone: updated.phone, company: updated.company, position: updated.position, pdpaConsent: updated.pdpaConsent },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ user: updated });
  } catch (error) {
    console.error('Failed to update profile:', error);
    res.status(500).json({ error: 'ไม่สามารถบันทึกข้อมูลโปรไฟล์ได้' });
  }
});

adminRouter.get('/dashboard/metrics', requireAuth, requireRole('STAFF', 'ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    let allCourses = await db.select().from(courses).orderBy(asc(courses.startAt));
    let allRegs = await db.select().from(registrations);

    if (user.role === 'STAFF') {
      const assignedIds = await getAssignedCourseIdsForStaff(user.id);
      allCourses = allCourses.filter((c) => assignedIds.includes(c.id));
      allRegs = allRegs.filter((r) => assignedIds.includes(r.courseId));
    }

    let reviewSumMs = 0;
    let reviewCount = 0;
    let approvalSumMs = 0;
    let approvalCount = 0;
    let emailSumMs = 0;
    let emailCount = 0;

    for (const r of allRegs) {
      if (r.reviewedAt && r.submittedAt) {
        const diff = r.reviewedAt.getTime() - r.submittedAt.getTime();
        if (diff >= 0) {
          reviewSumMs += diff;
          reviewCount++;
        }
      }
      if (r.approvedAt && r.submittedAt) {
        const diff = r.approvedAt.getTime() - r.submittedAt.getTime();
        if (diff >= 0) {
          approvalSumMs += diff;
          approvalCount++;
        }
      }
      if (r.emailSentAt && r.approvedAt) {
        const diff = r.emailSentAt.getTime() - r.approvedAt.getTime();
        if (diff >= 0) {
          emailSumMs += diff;
          emailCount++;
        }
      }
    }

    const totalSeats = allCourses.reduce((acc, c) => acc + c.maxSeats, 0);
    const totalOccupiedSeats = allCourses.reduce((acc, c) => acc + c.registeredCount, 0);

    const courseBreakdown = allCourses.map((c) => {
      const cRegs = allRegs.filter((r) => r.courseId === c.id);
      const pendingCount = cRegs.filter(
        (r) => r.status === 'WAITING_VALIDATION' || r.status === 'WAITING_APPROVAL' || r.status === 'SUBMITTED',
      ).length;
      return {
        courseId: c.id,
        code: c.code,
        name: c.name,
        category: c.category,
        status: c.status as CourseStatus,
        maxSeats: c.maxSeats,
        registeredCount: c.registeredCount,
        pendingCount,
        totalApplicants: cRegs.filter((r) => r.status !== 'CANCELLED').length,
      };
    });

    res.json({
      totals: {
        courses: allCourses.length,
        openCourses: allCourses.filter((c) => c.status === 'OPEN').length,
        registrations: allRegs.length,
        waitingValidation: allRegs.filter((r) => r.status === 'WAITING_VALIDATION' || r.status === 'SUBMITTED').length,
        waitingApproval: allRegs.filter((r) => r.status === 'WAITING_APPROVAL').length,
        approved: allRegs.filter((r) => r.status === 'APPROVED').length,
        rejected: allRegs.filter((r) => r.status === 'REJECTED').length,
        completed: allRegs.filter((r) => r.status === 'COMPLETED').length,
        cancelled: allRegs.filter((r) => r.status === 'CANCELLED').length,
        emailPending: allRegs.filter((r) => (r.status === 'APPROVED' || r.status === 'REJECTED') && r.emailStatus === 'PENDING').length,
        emailSent: allRegs.filter((r) => r.emailStatus === 'SENT').length,
        emailFailed: allRegs.filter((r) => r.emailStatus === 'FAILED').length,
      },
      kpis: {
        avgReviewMinutes: reviewCount > 0 ? Number((reviewSumMs / reviewCount / 60000).toFixed(1)) : null,
        avgEmailMinutes: emailCount > 0 ? Number((emailSumMs / emailCount / 60000).toFixed(1)) : null,
        avgApprovalHours: approvalCount > 0 ? Number((approvalSumMs / approvalCount / 3600000).toFixed(1)) : null,
        seatUtilizationPercent: totalSeats > 0 ? Math.round((totalOccupiedSeats / totalSeats) * 100) : 0,
        totalSeats,
        totalOccupiedSeats,
        reviewSampleSize: reviewCount,
        approvalSampleSize: approvalCount,
        emailSampleSize: emailCount,
      },
      courseBreakdown,
      emailConfigured: isEmailProviderConfigured(),
    });
  } catch (error) {
    console.error('Failed to compute metrics:', error);
    res.status(500).json({ error: 'ไม่สามารถคำนวณข้อมูล KPI ได้' });
  }
});

adminRouter.get('/users', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        fullName: users.fullName,
        email: users.email,
        phone: users.phone,
        company: users.company,
        position: users.position,
        role: users.role,
        accountStatus: users.accountStatus,
        pdpaConsent: users.pdpaConsent,
        pdpaConsentAt: users.pdpaConsentAt,
        pdpaConsentVersion: users.pdpaConsentVersion,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .orderBy(asc(users.createdAt));
    res.json({ users: rows });
  } catch (error) {
    console.error('Failed to list users:', error);
    res.status(500).json({ error: 'ไม่สามารถโหลดรายชื่อผู้ใช้งานได้' });
  }
});

adminRouter.patch('/users/:id/role', requireAuth, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'รหัสผู้ใช้งานไม่ถูกต้อง' });
    return;
  }
  const parsed = roleUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'บทบาทไม่ถูกต้อง' });
    return;
  }

  try {
    const actor = req.currentUser!;
    const [existing] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบผู้ใช้งาน' });
      return;
    }

    if (existing.id === actor.id && parsed.data.role !== 'SUPER_ADMIN') {
      res.status(400).json({ error: 'ไม่สามารถลดสิทธิ์ Super Admin ของบัญชีตนเองได้' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ role: parsed.data.role as UserRole, updatedAt: new Date() })
      .where(eq(users.id, targetUserId))
      .returning();

    await recordAuditLog({
      actor,
      action: 'USER_ROLE_CHANGE',
      targetType: 'USER',
      targetId: updated.email,
      detail: `เปลี่ยนสิทธิ์ผู้ใช้ ${updated.email} จาก ${existing.role} เป็น ${updated.role}`,
      beforeData: { role: existing.role },
      afterData: { role: updated.role },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ user: updated });
  } catch (error) {
    console.error('Failed to update role:', error);
    res.status(500).json({ error: 'ไม่สามารถเปลี่ยนสิทธิ์ผู้ใช้ได้' });
  }
});

adminRouter.patch('/users/:id/status', requireAuth, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'รหัสผู้ใช้งานไม่ถูกต้อง' });
    return;
  }
  const parsed = accountStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'สถานะบัญชีไม่ถูกต้อง' });
    return;
  }

  try {
    const actor = req.currentUser!;
    if (targetUserId === actor.id && parsed.data.accountStatus === 'SUSPENDED') {
      res.status(400).json({ error: 'ไม่สามารถระงับบัญชีตนเองได้' });
      return;
    }
    const [existing] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบผู้ใช้งาน' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ accountStatus: parsed.data.accountStatus, updatedAt: new Date() })
      .where(eq(users.id, targetUserId))
      .returning();

    await recordAuditLog({
      actor,
      action: 'USER_STATUS_CHANGE',
      targetType: 'USER',
      targetId: updated.email,
      detail: `เปลี่ยนสถานะบัญชี ${updated.email} เป็น ${updated.accountStatus}`,
      beforeData: { accountStatus: existing.accountStatus },
      afterData: { accountStatus: updated.accountStatus },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ user: updated });
  } catch (error) {
    console.error('Failed to update account status:', error);
    res.status(500).json({ error: 'ไม่สามารถเปลี่ยนสถานะบัญชีได้' });
  }
});

adminRouter.get('/audit-logs', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const limitParam = parsePositiveInt(typeof req.query.limit === 'string' ? req.query.limit : undefined);
    const limit = Math.min(limitParam ?? 100, 300);

    const rows = await db
      .select()
      .from(auditLogs)
      .where(actionFilter && actionFilter !== 'ALL' ? eq(auditLogs.action, actionFilter) : undefined)
      .orderBy(desc(auditLogs.timestamp))
      .limit(limit);

    res.json({ logs: rows });
  } catch (error) {
    console.error('Failed to fetch audit logs:', error);
    res.status(500).json({ error: 'ไม่สามารถโหลดประวัติการทำงานได้' });
  }
});
