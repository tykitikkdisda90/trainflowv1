import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { courses, registrations, users } from '../db/schema.ts';
import { recordAuditLog } from '../db/audit.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { dispatchApprovalEmail } from '../lib/email.ts';
import {
  EMAIL_REGEX,
  generateQrToken,
  generateRegCode,
  getAssignedCourseIdsForStaff,
  getClientMeta,
  isSafeHttpUrl,
  normalizePhone,
  parsePositiveInt,
  THAI_PHONE_REGEX,
} from '../lib/helpers.ts';
import type { RegistrationStatus } from '../types.ts';

const registrationCreateSchema = z.object({
  courseId: z.coerce.number().int().positive(),
  applicantName: z.string().trim().min(2, 'กรุณากรอกชื่อ-นามสกุล').max(150),
  applicantEmail: z.string().trim().email('รูปแบบอีเมลไม่ถูกต้อง').max(180),
  applicantPhone: z.string().trim().min(9, 'กรุณากรอกเบอร์โทรศัพท์ที่ถูกต้อง').max(30),
  company: z.string().trim().min(2, 'กรุณาระบุบริษัทหรือหน่วยงาน').max(150),
  position: z.string().trim().min(2, 'กรุณาระบุตำแหน่ง').max(120),
  attachmentUrl: z.string().trim().max(500).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
  pdpaConsent: z.boolean(),
});

const registrationUpdateSchema = z.object({
  applicantName: z.string().trim().min(2).max(150).optional(),
  applicantEmail: z.string().trim().email().max(180).optional(),
  applicantPhone: z.string().trim().min(9).max(30).optional(),
  company: z.string().trim().min(2).max(150).optional(),
  position: z.string().trim().min(2).max(120).optional(),
  attachmentUrl: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const reviewSchema = z.object({
  decision: z.enum(['PASS', 'RETURN']),
  note: z.string().trim().max(500).optional().default(''),
});

const rejectSchema = z.object({
  reason: z.string().trim().min(5, 'กรุณาระบุเหตุผลในการปฏิเสธอย่างน้อย 5 ตัวอักษร').max(600),
});

const checkInSchema = z.object({
  qrToken: z.string().trim().min(6, 'รหัส QR Token ไม่ถูกต้อง').max(64),
});

export const registrationsRouter = Router();

registrationsRouter.post('/registrations/validate', requireAuth, async (req: AuthRequest, res) => {
  const courseId = Number(req.body?.courseId);
  const email = String(req.body?.applicantEmail || '').trim().toLowerCase();
  const phone = normalizePhone(String(req.body?.applicantPhone || ''));
  const attachmentUrl = String(req.body?.attachmentUrl || '').trim();
  const pdpaConsent = Boolean(req.body?.pdpaConsent);

  const checks: Array<{ key: string; label: string; passed: boolean; message: string }> = [];
  checks.push({
    key: 'email',
    label: 'รูปแบบอีเมล',
    passed: EMAIL_REGEX.test(email),
    message: EMAIL_REGEX.test(email) ? 'รูปแบบอีเมลถูกต้อง' : 'รูปแบบอีเมลไม่ถูกต้อง',
  });
  checks.push({
    key: 'phone',
    label: 'รูปแบบเบอร์โทรศัพท์',
    passed: THAI_PHONE_REGEX.test(phone),
    message: THAI_PHONE_REGEX.test(phone) ? 'รูปแบบเบอร์โทรศัพท์ถูกต้อง' : 'ควรเป็นเบอร์โทรไทย 9–10 หลัก (เช่น 0812345678)',
  });
  checks.push({
    key: 'attachment',
    label: 'ลิงก์ไฟล์แนบ',
    passed: isSafeHttpUrl(attachmentUrl),
    message: isSafeHttpUrl(attachmentUrl) ? (attachmentUrl ? 'URL ปลอดภัย' : 'ไม่มีไฟล์แนบ (ไม่บังคับ)') : 'รองรับเฉพาะลิงก์ http:// หรือ https://',
  });
  checks.push({
    key: 'pdpa',
    label: 'ความยินยอม PDPA',
    passed: pdpaConsent,
    message: pdpaConsent ? 'ยินยอมนโยบายคุ้มครองข้อมูลส่วนบุคคลแล้ว' : 'กรุณายืนยันความยินยอม PDPA ก่อนส่งคำขอ',
  });

  if (Number.isInteger(courseId) && courseId > 0) {
    try {
      const [course] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
      if (course) {
        const remaining = course.maxSeats - course.registeredCount;
        const deadlinePassed = course.registrationDeadline ? new Date() > course.registrationDeadline : false;
        checks.push({
          key: 'seats',
          label: 'ที่นั่งว่างในหลักสูตร',
          passed: course.status === 'OPEN' && remaining > 0 && !deadlinePassed,
          message:
            course.status !== 'OPEN'
              ? 'หลักสูตรปิดรับสมัครแล้ว'
              : deadlinePassed
                ? 'เลยกำหนดปิดรับสมัครแล้ว'
                : remaining > 0
                  ? `เหลือ ${remaining} ที่นั่ง`
                  : 'ที่นั่งเต็มแล้ว',
        });

        if (EMAIL_REGEX.test(email)) {
          const dup = await db
            .select({ id: registrations.id, regCode: registrations.regCode })
            .from(registrations)
            .where(
              and(
                eq(registrations.courseId, courseId),
                sql`lower(${registrations.applicantEmail}) = ${email}`,
                ne(registrations.status, 'CANCELLED'),
                ne(registrations.status, 'REJECTED'),
              ),
            )
            .limit(1);
          checks.push({
            key: 'duplicate',
            label: 'ตรวจสอบข้อมูลซ้ำ',
            passed: dup.length === 0,
            message: dup.length === 0 ? 'ไม่พบการลงทะเบียนซ้ำในหลักสูตรนี้' : `พบการสมัครซ้ำแล้ว (${dup[0].regCode})`,
          });
        }
      }
    } catch (error) {
      console.error('Validate dry-run error:', error);
    }
  }

  res.json({
    valid: checks.every((c) => c.passed),
    checks,
  });
});

registrationsRouter.get('/registrations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const emailFilter = typeof req.query.emailStatus === 'string' ? req.query.emailStatus.trim() : '';
    const courseFilter = typeof req.query.courseId === 'string' ? parsePositiveInt(req.query.courseId) : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const conditions = [];
    let staffHasNoAssignments = false;

    if (user.role === 'USER') {
      conditions.push(eq(registrations.userId, user.id));
    } else if (user.role === 'STAFF') {
      const assignedIds = await getAssignedCourseIdsForStaff(user.id);
      if (assignedIds.length === 0) {
        staffHasNoAssignments = true;
        conditions.push(eq(registrations.userId, user.id));
      } else {
        conditions.push(or(inArray(registrations.courseId, assignedIds), eq(registrations.userId, user.id)));
      }
    }

    if (statusFilter && statusFilter !== 'ALL') {
      conditions.push(eq(registrations.status, statusFilter));
    }
    if (emailFilter && emailFilter !== 'ALL') {
      conditions.push(eq(registrations.emailStatus, emailFilter));
    }
    if (courseFilter) {
      conditions.push(eq(registrations.courseId, courseFilter));
    }

    const rows = await db
      .select({
        id: registrations.id,
        regCode: registrations.regCode,
        userId: registrations.userId,
        courseId: registrations.courseId,
        courseCode: courses.code,
        courseName: courses.name,
        courseCategory: courses.category,
        courseLocation: courses.location,
        courseStartAt: courses.startAt,
        courseEndAt: courses.endAt,
        courseMaxSeats: courses.maxSeats,
        courseRegisteredCount: courses.registeredCount,
        applicantName: registrations.applicantName,
        applicantEmail: registrations.applicantEmail,
        applicantPhone: registrations.applicantPhone,
        company: registrations.company,
        position: registrations.position,
        attachmentUrl: registrations.attachmentUrl,
        notes: registrations.notes,
        pdpaConsent: registrations.pdpaConsent,
        pdpaConsentAt: registrations.pdpaConsentAt,
        status: registrations.status,
        validationSummary: registrations.validationSummary,
        emailStatus: registrations.emailStatus,
        emailRetryCount: registrations.emailRetryCount,
        emailLastError: registrations.emailLastError,
        emailSentAt: registrations.emailSentAt,
        reviewedBy: registrations.reviewedBy,
        reviewedAt: registrations.reviewedAt,
        reviewNote: registrations.reviewNote,
        approvedBy: registrations.approvedBy,
        approvedAt: registrations.approvedAt,
        rejectReason: registrations.rejectReason,
        qrToken: registrations.qrToken,
        submittedAt: registrations.submittedAt,
        createdAt: registrations.createdAt,
        updatedAt: registrations.updatedAt,
      })
      .from(registrations)
      .innerJoin(courses, eq(registrations.courseId, courses.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(registrations.submittedAt));

    const actorIds = new Set<number>();
    for (const r of rows) {
      if (r.reviewedBy) actorIds.add(r.reviewedBy);
      if (r.approvedBy) actorIds.add(r.approvedBy);
    }
    const actorNameMap = new Map<number, string>();
    if (actorIds.size > 0) {
      const actors = await db
        .select({ id: users.id, fullName: users.fullName, email: users.email })
        .from(users)
        .where(inArray(users.id, Array.from(actorIds)));
      for (const a of actors) {
        actorNameMap.set(a.id, a.fullName || a.email);
      }
    }

    const filtered = search
      ? rows.filter(
          (r) =>
            r.regCode.toLowerCase().includes(search) ||
            r.applicantName.toLowerCase().includes(search) ||
            r.applicantEmail.toLowerCase().includes(search) ||
            r.company.toLowerCase().includes(search) ||
            r.courseName.toLowerCase().includes(search) ||
            r.courseCode.toLowerCase().includes(search),
        )
      : rows;

    res.json({
      staffHasNoAssignments,
      registrations: filtered.map((r) => ({
        ...r,
        reviewedByName: r.reviewedBy ? actorNameMap.get(r.reviewedBy) ?? null : null,
        approvedByName: r.approvedBy ? actorNameMap.get(r.approvedBy) ?? null : null,
      })),
    });
  } catch (error) {
    console.error('Failed to list registrations:', error);
    res.status(500).json({ error: 'ไม่สามารถโหลดรายการลงทะเบียนได้' });
  }
});

registrationsRouter.post('/registrations', requireAuth, async (req: AuthRequest, res) => {
  const parsed = registrationCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลใบสมัครไม่ถูกต้อง' });
    return;
  }

  const normalizedEmail = parsed.data.applicantEmail.toLowerCase();
  const normalizedPhone = normalizePhone(parsed.data.applicantPhone);

  if (!EMAIL_REGEX.test(normalizedEmail)) {
    res.status(400).json({ error: 'รูปแบบอีเมลไม่ถูกต้อง' });
    return;
  }
  if (!THAI_PHONE_REGEX.test(normalizedPhone)) {
    res.status(400).json({ error: 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง (เช่น 0812345678)' });
    return;
  }
  if (!isSafeHttpUrl(parsed.data.attachmentUrl || '')) {
    res.status(400).json({ error: 'ลิงก์ไฟล์แนบต้องขึ้นต้นด้วย http:// หรือ https://' });
    return;
  }
  if (!parsed.data.pdpaConsent) {
    res.status(400).json({ error: 'กรุณายอมรับเงื่อนไขความยินยอมข้อมูลส่วนบุคคล (PDPA) ก่อนส่งคำขอ' });
    return;
  }

  try {
    const user = req.currentUser!;
    const created = await db.transaction(async (tx) => {
      const [course] = await tx
        .select()
        .from(courses)
        .where(eq(courses.id, parsed.data.courseId))
        .limit(1);

      if (!course) {
        throw Object.assign(new Error('ไม่พบหลักสูตรที่เลือก'), { statusCode: 404 });
      }
      if (course.status !== 'OPEN') {
        throw Object.assign(new Error('หลักสูตรนี้ยังไม่เปิดรับสมัครหรือปิดรับสมัครแล้ว'), { statusCode: 400 });
      }
      if (course.registrationDeadline && new Date() > course.registrationDeadline) {
        throw Object.assign(new Error('เลยกำหนดปิดรับสมัครของหลักสูตรนี้แล้ว'), { statusCode: 400 });
      }
      if (course.registeredCount >= course.maxSeats) {
        throw Object.assign(new Error('ขออภัย ที่นั่งของหลักสูตรนี้เต็มแล้ว'), { statusCode: 409 });
      }

      const duplicate = await tx
        .select({ id: registrations.id, regCode: registrations.regCode })
        .from(registrations)
        .where(
          and(
            eq(registrations.courseId, parsed.data.courseId),
            sql`lower(${registrations.applicantEmail}) = ${normalizedEmail}`,
            ne(registrations.status, 'CANCELLED'),
            ne(registrations.status, 'REJECTED'),
          ),
        )
        .limit(1);

      if (duplicate.length > 0) {
        throw Object.assign(
          new Error(`อีเมลนี้ได้ลงทะเบียนหลักสูตรนี้แล้ว (${duplicate[0].regCode})`),
          { statusCode: 409 },
        );
      }

      const now = new Date();
      const [inserted] = await tx
        .insert(registrations)
        .values({
          regCode: generateRegCode(),
          userId: user.id,
          courseId: course.id,
          applicantName: parsed.data.applicantName,
          applicantEmail: normalizedEmail,
          applicantPhone: normalizedPhone,
          company: parsed.data.company,
          position: parsed.data.position,
          attachmentUrl: parsed.data.attachmentUrl ?? '',
          notes: parsed.data.notes ?? '',
          pdpaConsent: true,
          pdpaConsentAt: now,
          status: 'WAITING_VALIDATION',
          validationSummary: 'ผ่านการตรวจสอบอัตโนมัติ (อีเมล, เบอร์โทร, ไม่ซ้ำ, ที่นั่งว่าง, PDPA) — รอเจ้าหน้าที่ตรวจสอบ',
          emailStatus: 'PENDING',
          submittedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx
        .update(users)
        .set({
          fullName: user.fullName || parsed.data.applicantName,
          phone: user.phone || normalizedPhone,
          company: user.company || parsed.data.company,
          position: user.position || parsed.data.position,
          pdpaConsent: true,
          pdpaConsentAt: user.pdpaConsentAt ?? now,
          pdpaConsentVersion: user.pdpaConsentVersion ?? 'v1.0-2569',
          updatedAt: now,
        })
        .where(eq(users.id, user.id));

      return { inserted, course };
    });

    await recordAuditLog({
      actor: user,
      action: 'REG_SUBMIT',
      targetType: 'REGISTRATION',
      targetId: created.inserted.regCode,
      detail: `ลงทะเบียนหลักสูตร ${created.course.code}: ${created.course.name}`,
      afterData: {
        regCode: created.inserted.regCode,
        courseCode: created.course.code,
        status: created.inserted.status,
      },
      ipOrDevice: getClientMeta(req),
    });

    res.status(201).json({ registration: created.inserted });
  } catch (error: unknown) {
    const appErr = error as { statusCode?: number; message?: string };
    if (appErr.statusCode && appErr.message) {
      res.status(appErr.statusCode).json({ error: appErr.message });
      return;
    }
    console.error('Failed to submit registration:', error);
    res.status(500).json({ error: 'ไม่สามารถส่งใบสมัครอบรมได้' });
  }
});

registrationsRouter.post('/registrations/check-in', requireAuth, requireRole('STAFF', 'ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const parsed = checkInSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'รหัส QR Token ไม่ถูกต้อง' });
    return;
  }

  try {
    const user = req.currentUser!;
    const token = parsed.data.qrToken.toUpperCase();
    const [existing] = await db
      .select()
      .from(registrations)
      .where(eq(registrations.qrToken, token))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'ไม่พบรหัสเช็กอิน (QR Token) นี้ในระบบ' });
      return;
    }

    if (user.role === 'STAFF') {
      const assignedIds = await getAssignedCourseIdsForStaff(user.id);
      if (assignedIds.length > 0 && !assignedIds.includes(existing.courseId)) {
        res.status(403).json({ error: 'คุณไม่ได้รับมอบหมายให้ดูแลหลักสูตรนี้' });
        return;
      }
    }

    if (existing.status === 'COMPLETED') {
      res.status(409).json({ error: `ผู้สมัคร ${existing.applicantName} (${existing.regCode}) เช็กอินเรียบร้อยแล้ว`, registration: existing });
      return;
    }

    if (existing.status !== 'APPROVED') {
      res.status(400).json({ error: `ไม่สามารถเช็กอินได้ เนื่องจากสถานะปัจจุบันคือ ${existing.status}` });
      return;
    }

    const [updated] = await db
      .update(registrations)
      .set({ status: 'COMPLETED', updatedAt: new Date() })
      .where(eq(registrations.id, existing.id))
      .returning();

    await recordAuditLog({
      actor: user,
      action: 'REG_COMPLETE',
      targetType: 'REGISTRATION',
      targetId: updated.regCode,
      detail: `เช็กอินหน้างานด้วย QR Token (${token})`,
      beforeData: { status: existing.status },
      afterData: { status: 'COMPLETED', qrToken: token },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ registration: updated });
  } catch (error) {
    console.error('Failed to check in registration:', error);
    res.status(500).json({ error: 'ไม่สามารถบันทึกการเช็กอินได้' });
  }
});

registrationsRouter.patch('/registrations/:id', requireAuth, async (req: AuthRequest, res) => {
  const regId = parsePositiveInt(req.params.id);
  if (!regId) {
    res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });
    return;
  }

  const parsed = registrationUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลแก้ไขไม่ถูกต้อง' });
    return;
  }

  try {
    const user = req.currentUser!;
    const [existing] = await db.select().from(registrations).where(eq(registrations.id, regId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบใบสมัคร' });
      return;
    }

    const isOwner = existing.userId === user.id;
    const isAdminLike = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    if (!isOwner && !isAdminLike) {
      res.status(403).json({ error: 'คุณไม่มีสิทธิ์แก้ไขใบสมัครนี้' });
      return;
    }

    const editableStatuses: RegistrationStatus[] = ['DRAFT', 'SUBMITTED', 'WAITING_VALIDATION', 'WAITING_APPROVAL'];
    if (!isAdminLike && !editableStatuses.includes(existing.status as RegistrationStatus)) {
      res.status(400).json({ error: 'ไม่สามารถแก้ไขข้อมูลหลังการอนุมัติหรือปิดคำขอแล้ว' });
      return;
    }

    const nextPhone = parsed.data.applicantPhone ? normalizePhone(parsed.data.applicantPhone) : existing.applicantPhone;
    if (!THAI_PHONE_REGEX.test(nextPhone)) {
      res.status(400).json({ error: 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง' });
      return;
    }
    const nextAttachment = parsed.data.attachmentUrl !== undefined ? parsed.data.attachmentUrl : existing.attachmentUrl;
    if (!isSafeHttpUrl(nextAttachment)) {
      res.status(400).json({ error: 'ลิงก์ไฟล์แนบไม่ปลอดภัย' });
      return;
    }

    const nextEmail = parsed.data.applicantEmail ? parsed.data.applicantEmail.toLowerCase() : existing.applicantEmail;
    if (!EMAIL_REGEX.test(nextEmail)) {
      res.status(400).json({ error: 'รูปแบบอีเมลไม่ถูกต้อง' });
      return;
    }
    if (nextEmail !== existing.applicantEmail.toLowerCase()) {
      const dup = await db
        .select({ id: registrations.id, regCode: registrations.regCode })
        .from(registrations)
        .where(
          and(
            eq(registrations.courseId, existing.courseId),
            sql`lower(${registrations.applicantEmail}) = ${nextEmail}`,
            ne(registrations.id, regId),
            ne(registrations.status, 'CANCELLED'),
            ne(registrations.status, 'REJECTED'),
          ),
        )
        .limit(1);
      if (dup.length > 0) {
        res.status(409).json({ error: `อีเมลนี้ได้ลงทะเบียนหลักสูตรนี้แล้ว (${dup[0].regCode})` });
        return;
      }
    }

    const [updated] = await db
      .update(registrations)
      .set({
        applicantName: parsed.data.applicantName ?? existing.applicantName,
        applicantEmail: nextEmail,
        applicantPhone: nextPhone,
        company: parsed.data.company ?? existing.company,
        position: parsed.data.position ?? existing.position,
        attachmentUrl: nextAttachment,
        notes: parsed.data.notes ?? existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(registrations.id, regId))
      .returning();

    await recordAuditLog({
      actor: user,
      action: 'REG_UPDATE',
      targetType: 'REGISTRATION',
      targetId: updated.regCode,
      detail: 'แก้ไขข้อมูลผู้สมัครก่อนอนุมัติ',
      beforeData: { applicantName: existing.applicantName, applicantPhone: existing.applicantPhone, company: existing.company, position: existing.position },
      afterData: { applicantName: updated.applicantName, applicantPhone: updated.applicantPhone, company: updated.company, position: updated.position },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ registration: updated });
  } catch (error) {
    console.error('Failed to update registration:', error);
    res.status(500).json({ error: 'ไม่สามารถแก้ไขใบสมัครได้' });
  }
});

registrationsRouter.post('/registrations/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  const regId = parsePositiveInt(req.params.id);
  if (!regId) {
    res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });
    return;
  }

  try {
    const user = req.currentUser!;
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(registrations).where(eq(registrations.id, regId)).limit(1);
      if (!existing) throw Object.assign(new Error('ไม่พบใบสมัคร'), { statusCode: 404 });

      const isOwner = existing.userId === user.id;
      const isAdminLike = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
      if (!isOwner && !isAdminLike) {
        throw Object.assign(new Error('คุณไม่มีสิทธิ์ยกเลิกใบสมัครนี้'), { statusCode: 403 });
      }
      if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
        throw Object.assign(new Error('ไม่สามารถยกเลิกใบสมัครที่ปิดไปแล้วได้'), { statusCode: 400 });
      }

      if (existing.status === 'APPROVED') {
        await tx
          .update(courses)
          .set({
            registeredCount: sql`GREATEST(${courses.registeredCount} - 1, 0)`,
            updatedAt: new Date(),
          })
          .where(eq(courses.id, existing.courseId));
      }

      const [updated] = await tx
        .update(registrations)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(eq(registrations.id, regId))
        .returning();

      return { existing, updated };
    });

    await recordAuditLog({
      actor: user,
      action: 'REG_CANCEL',
      targetType: 'REGISTRATION',
      targetId: result.updated.regCode,
      detail: 'ยกเลิกคำขอลงทะเบียน',
      beforeData: { status: result.existing.status },
      afterData: { status: 'CANCELLED' },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ registration: result.updated });
  } catch (error: unknown) {
    const appErr = error as { statusCode?: number; message?: string };
    if (appErr.statusCode && appErr.message) {
      res.status(appErr.statusCode).json({ error: appErr.message });
      return;
    }
    console.error('Failed to cancel registration:', error);
    res.status(500).json({ error: 'ไม่สามารถยกเลิกใบสมัครได้' });
  }
});

registrationsRouter.post('/registrations/:id/review', requireAuth, requireRole('STAFF', 'ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const regId = parsePositiveInt(req.params.id);
  if (!regId) {
    res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });
    return;
  }
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'ผลการตรวจสอบไม่ถูกต้อง' });
    return;
  }

  try {
    const user = req.currentUser!;
    const [existing] = await db.select().from(registrations).where(eq(registrations.id, regId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบใบสมัคร' });
      return;
    }

    if (user.role === 'STAFF') {
      const assignedIds = await getAssignedCourseIdsForStaff(user.id);
      if (!assignedIds.includes(existing.courseId)) {
        res.status(403).json({ error: 'คุณไม่ได้รับมอบหมายให้ตรวจสอบหลักสูตรนี้' });
        return;
      }
    }

    if (!['SUBMITTED', 'WAITING_VALIDATION', 'WAITING_APPROVAL'].includes(existing.status)) {
      res.status(400).json({ error: 'ใบสมัครนี้ไม่อยู่ในขั้นตอนรอตรวจสอบ' });
      return;
    }

    const nextStatus: RegistrationStatus =
      parsed.data.decision === 'PASS' ? 'WAITING_APPROVAL' : 'WAITING_VALIDATION';
    const [updated] = await db
      .update(registrations)
      .set({
        status: nextStatus,
        reviewedBy: user.id,
        reviewedAt: new Date(),
        reviewNote: parsed.data.note ?? '',
        updatedAt: new Date(),
      })
      .where(eq(registrations.id, regId))
      .returning();

    await recordAuditLog({
      actor: user,
      action: parsed.data.decision === 'PASS' ? 'REG_REVIEW_PASS' : 'REG_REVIEW_RETURN',
      targetType: 'REGISTRATION',
      targetId: updated.regCode,
      detail:
        parsed.data.decision === 'PASS'
          ? `ตรวจสอบข้อมูลผ่านและส่งต่อรออนุมัติ ${parsed.data.note ? `(${parsed.data.note})` : ''}`
          : `ส่งกลับตรวจสอบข้อมูลเพิ่มเติม (${parsed.data.note || 'ไม่ระบุ'})`,
      beforeData: { status: existing.status },
      afterData: { status: nextStatus, reviewNote: parsed.data.note },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ registration: updated });
  } catch (error) {
    console.error('Failed to review registration:', error);
    res.status(500).json({ error: 'ไม่สามารถบันทึกผลการตรวจสอบได้' });
  }
});

registrationsRouter.post('/registrations/:id/approve', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const regId = parsePositiveInt(req.params.id);
  if (!regId) {
    res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });
    return;
  }

  try {
    const user = req.currentUser!;
    const approved = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(registrations).where(eq(registrations.id, regId)).limit(1);
      if (!existing) throw Object.assign(new Error('ไม่พบใบสมัคร'), { statusCode: 404 });

      if (existing.status === 'APPROVED' || existing.status === 'COMPLETED') {
        throw Object.assign(new Error('ใบสมัครนี้ได้รับการอนุมัติแล้ว'), { statusCode: 400 });
      }
      if (existing.status === 'CANCELLED') {
        throw Object.assign(new Error('ไม่สามารถอนุมัติใบสมัครที่ถูกยกเลิกได้'), { statusCode: 400 });
      }

      const [updatedCourse] = await tx
        .update(courses)
        .set({
          registeredCount: sql`${courses.registeredCount} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(courses.id, existing.courseId),
            sql`${courses.registeredCount} < ${courses.maxSeats}`,
          ),
        )
        .returning();

      if (!updatedCourse) {
        throw Object.assign(new Error('ไม่สามารถอนุมัติได้ เนื่องจากที่นั่งของหลักสูตรนี้เต็มแล้ว'), { statusCode: 409 });
      }

      const now = new Date();
      const qrToken = generateQrToken();
      const [updatedReg] = await tx
        .update(registrations)
        .set({
          status: 'APPROVED',
          approvedBy: user.id,
          approvedAt: now,
          reviewedBy: existing.reviewedBy ?? user.id,
          reviewedAt: existing.reviewedAt ?? now,
          rejectReason: '',
          qrToken,
          emailStatus: 'PENDING',
          updatedAt: now,
        })
        .where(eq(registrations.id, regId))
        .returning();

      return { existing, updatedReg, updatedCourse };
    });

    const emailResult = await dispatchApprovalEmail({
      to: approved.updatedReg.applicantEmail,
      applicantName: approved.updatedReg.applicantName,
      courseName: approved.updatedCourse.name,
      courseCode: approved.updatedCourse.code,
      regCode: approved.updatedReg.regCode,
      decision: 'APPROVED',
      qrToken: approved.updatedReg.qrToken,
      location: approved.updatedCourse.location,
      startAt: approved.updatedCourse.startAt.toLocaleString('th-TH'),
    });

    const [finalReg] = await db
      .update(registrations)
      .set({
        emailStatus: emailResult.status,
        emailLastError: emailResult.error,
        emailSentAt: emailResult.sentAt,
        emailRetryCount: emailResult.status === 'FAILED' ? sql`${registrations.emailRetryCount} + 1` : approved.updatedReg.emailRetryCount,
        updatedAt: new Date(),
      })
      .where(eq(registrations.id, regId))
      .returning();

    await recordAuditLog({
      actor: user,
      action: 'REG_APPROVE',
      targetType: 'REGISTRATION',
      targetId: finalReg.regCode,
      detail: `อนุมัติใบสมัครเข้าอบรมหลักสูตร ${approved.updatedCourse.code} (อีเมล: ${emailResult.status})`,
      beforeData: { status: approved.existing.status },
      afterData: { status: 'APPROVED', emailStatus: emailResult.status, qrToken: finalReg.qrToken },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ registration: finalReg, emailResult });
  } catch (error: unknown) {
    const appErr = error as { statusCode?: number; message?: string };
    if (appErr.statusCode && appErr.message) {
      res.status(appErr.statusCode).json({ error: appErr.message });
      return;
    }
    console.error('Failed to approve registration:', error);
    res.status(500).json({ error: 'ไม่สามารถอนุมัติใบสมัครได้' });
  }
});

registrationsRouter.post('/registrations/:id/reject', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const regId = parsePositiveInt(req.params.id);
  if (!regId) {
    res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });
    return;
  }
  const parsed = rejectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'กรุณาระบุเหตุผลในการปฏิเสธ' });
    return;
  }

  try {
    const user = req.currentUser!;
    const rejected = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(registrations).where(eq(registrations.id, regId)).limit(1);
      if (!existing) throw Object.assign(new Error('ไม่พบใบสมัคร'), { statusCode: 404 });
      if (existing.status === 'REJECTED' || existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
        throw Object.assign(new Error('ไม่สามารถปฏิเสธใบสมัครในสถานะนี้ได้'), { statusCode: 400 });
      }

      if (existing.status === 'APPROVED') {
        await tx
          .update(courses)
          .set({
            registeredCount: sql`GREATEST(${courses.registeredCount} - 1, 0)`,
            updatedAt: new Date(),
          })
          .where(eq(courses.id, existing.courseId));
      }

      const [course] = await tx.select().from(courses).where(eq(courses.id, existing.courseId)).limit(1);
      const now = new Date();
      const [updatedReg] = await tx
        .update(registrations)
        .set({
          status: 'REJECTED',
          approvedBy: user.id,
          approvedAt: now,
          reviewedBy: existing.reviewedBy ?? user.id,
          reviewedAt: existing.reviewedAt ?? now,
          rejectReason: parsed.data.reason,
          emailStatus: 'PENDING',
          updatedAt: now,
        })
        .where(eq(registrations.id, regId))
        .returning();

      return { existing, updatedReg, course };
    });

    const emailResult = await dispatchApprovalEmail({
      to: rejected.updatedReg.applicantEmail,
      applicantName: rejected.updatedReg.applicantName,
      courseName: rejected.course?.name ?? '',
      courseCode: rejected.course?.code ?? '',
      regCode: rejected.updatedReg.regCode,
      decision: 'REJECTED',
      rejectReason: parsed.data.reason,
    });

    const [finalReg] = await db
      .update(registrations)
      .set({
        emailStatus: emailResult.status,
        emailLastError: emailResult.error,
        emailSentAt: emailResult.sentAt,
        emailRetryCount:
          emailResult.status === 'FAILED'
            ? sql`${registrations.emailRetryCount} + 1`
            : rejected.updatedReg.emailRetryCount,
        updatedAt: new Date(),
      })
      .where(eq(registrations.id, regId))
      .returning();

    await recordAuditLog({
      actor: user,
      action: 'REG_REJECT',
      targetType: 'REGISTRATION',
      targetId: finalReg.regCode,
      detail: `ปฏิเสธใบสมัคร เหตุผล: ${parsed.data.reason}`,
      beforeData: { status: rejected.existing.status },
      afterData: { status: 'REJECTED', rejectReason: parsed.data.reason, emailStatus: emailResult.status },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ registration: finalReg, emailResult });
  } catch (error: unknown) {
    const appErr = error as { statusCode?: number; message?: string };
    if (appErr.statusCode && appErr.message) {
      res.status(appErr.statusCode).json({ error: appErr.message });
      return;
    }
    console.error('Failed to reject registration:', error);
    res.status(500).json({ error: 'ไม่สามารถปฏิเสธใบสมัครได้' });
  }
});

registrationsRouter.post('/registrations/:id/complete', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const regId = parsePositiveInt(req.params.id);
  if (!regId) {
    res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });
    return;
  }
  try {
    const [existing] = await db.select().from(registrations).where(eq(registrations.id, regId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบใบสมัคร' });
      return;
    }
    if (existing.status !== 'APPROVED') {
      res.status(400).json({ error: 'ยืนยันเสร็จสิ้นการอบรมได้เฉพาะใบสมัครที่อนุมัติแล้วเท่านั้น' });
      return;
    }
    const [updated] = await db
      .update(registrations)
      .set({ status: 'COMPLETED', updatedAt: new Date() })
      .where(eq(registrations.id, regId))
      .returning();

    await recordAuditLog({
      actor: req.currentUser!,
      action: 'REG_COMPLETE',
      targetType: 'REGISTRATION',
      targetId: updated.regCode,
      detail: 'ยืนยันผู้สมัครเข้าร่วมอบรมเสร็จสิ้น',
      beforeData: { status: existing.status },
      afterData: { status: 'COMPLETED' },
      ipOrDevice: getClientMeta(req),
    });
    res.json({ registration: updated });
  } catch (error) {
    console.error('Failed to complete registration:', error);
    res.status(500).json({ error: 'ไม่สามารถอัปเดตสถานะได้' });
  }
});

registrationsRouter.post('/registrations/:id/retry-email', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const regId = parsePositiveInt(req.params.id);
  if (!regId) {
    res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });
    return;
  }

  try {
    const [existing] = await db.select().from(registrations).where(eq(registrations.id, regId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบใบสมัคร' });
      return;
    }
    if (existing.status !== 'APPROVED' && existing.status !== 'REJECTED') {
      res.status(400).json({ error: 'ส่งอีเมลแจ้งผลได้เฉพาะรายการที่อนุมัติหรือปฏิเสธแล้ว' });
      return;
    }
    const [course] = await db.select().from(courses).where(eq(courses.id, existing.courseId)).limit(1);

    const emailResult = await dispatchApprovalEmail({
      to: existing.applicantEmail,
      applicantName: existing.applicantName,
      courseName: course?.name ?? '',
      courseCode: course?.code ?? '',
      regCode: existing.regCode,
      decision: existing.status,
      rejectReason: existing.rejectReason,
      qrToken: existing.qrToken,
      location: course?.location,
      startAt: course?.startAt.toLocaleString('th-TH'),
    });

    const [updated] = await db
      .update(registrations)
      .set({
        emailStatus: emailResult.status,
        emailLastError: emailResult.error,
        emailSentAt: emailResult.sentAt,
        emailRetryCount: existing.emailRetryCount + 1,
        updatedAt: new Date(),
      })
      .where(eq(registrations.id, regId))
      .returning();

    await recordAuditLog({
      actor: req.currentUser!,
      action: 'EMAIL_RETRY',
      targetType: 'REGISTRATION',
      targetId: updated.regCode,
      detail: `ลองส่งอีเมลซ้ำ ครั้งที่ ${updated.emailRetryCount} (ผลลัพธ์: ${emailResult.status})`,
      afterData: { emailStatus: emailResult.status, retryCount: updated.emailRetryCount },
      ipOrDevice: getClientMeta(req),
    });

    res.json({ registration: updated, emailResult });
  } catch (error) {
    console.error('Failed to retry email:', error);
    res.status(500).json({ error: 'ไม่สามารถส่งอีเมลซ้ำได้' });
  }
});
