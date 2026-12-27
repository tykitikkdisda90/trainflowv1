import { Router } from 'express';
import { z } from 'zod';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { courses, courseStaffAssignments, registrations, users } from '../db/schema.ts';
import { recordAuditLog } from '../db/audit.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  getAssignedCourseIdsForStaff,
  getClientMeta,
  hydrateCoursesWithStaff,
  isSafeHttpUrl,
  parsePositiveInt,
} from '../lib/helpers.ts';
import type { CourseStatus } from '../types.ts';

const courseSchema = z.object({
  code: z.string().trim().min(3, 'รหัสหลักสูตรอย่างน้อย 3 ตัวอักษร').max(40),
  name: z.string().trim().min(3, 'ชื่อหลักสูตรอย่างน้อย 3 ตัวอักษร').max(200),
  category: z.string().trim().min(2, 'กรุณาระบุหมวดหมู่').max(100),
  description: z.string().trim().max(2000).optional().default(''),
  instructor: z.string().trim().max(150).optional().default(''),
  startAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'วันที่เริ่มต้นไม่ถูกต้อง'),
  endAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'วันที่สิ้นสุดไม่ถูกต้อง'),
  registrationDeadline: z.string().nullable().optional(),
  location: z.string().trim().min(2, 'กรุณาระบุสถานที่อบรม').max(200),
  maxSeats: z.coerce.number().int().min(1, 'จำนวนที่นั่งต้องอย่างน้อย 1').max(5000),
  status: z.enum(['DRAFT', 'OPEN', 'CLOSED', 'COMPLETED']).default('OPEN'),
  coverImage: z.string().trim().max(500).optional().default(''),
});

const courseUpdateSchema = z.object({
  code: z.string().trim().min(3, 'รหัสหลักสูตรอย่างน้อย 3 ตัวอักษร').max(40).optional(),
  name: z.string().trim().min(3, 'ชื่อหลักสูตรอย่างน้อย 3 ตัวอักษร').max(200).optional(),
  category: z.string().trim().min(2, 'กรุณาระบุหมวดหมู่').max(100).optional(),
  description: z.string().trim().max(2000).optional(),
  instructor: z.string().trim().max(150).optional(),
  startAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'วันที่เริ่มต้นไม่ถูกต้อง').optional(),
  endAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'วันที่สิ้นสุดไม่ถูกต้อง').optional(),
  registrationDeadline: z.string().nullable().optional(),
  location: z.string().trim().min(2, 'กรุณาระบุสถานที่อบรม').max(200).optional(),
  maxSeats: z.coerce.number().int().min(1, 'จำนวนที่นั่งต้องอย่างน้อย 1').max(5000).optional(),
  status: z.enum(['DRAFT', 'OPEN', 'CLOSED', 'COMPLETED']).optional(),
  coverImage: z.string().trim().max(500).optional(),
});

const staffAssignSchema = z.object({
  userIds: z.array(z.coerce.number().int().positive()).max(50),
});

export const coursesRouter = Router();

coursesRouter.get('/public/courses', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: courses.id,
        code: courses.code,
        name: courses.name,
        category: courses.category,
        description: courses.description,
        instructor: courses.instructor,
        startAt: courses.startAt,
        endAt: courses.endAt,
        registrationDeadline: courses.registrationDeadline,
        location: courses.location,
        maxSeats: courses.maxSeats,
        registeredCount: courses.registeredCount,
        status: courses.status,
        coverImage: courses.coverImage,
      })
      .from(courses)
      .where(eq(courses.status, 'OPEN'))
      .orderBy(asc(courses.startAt));
    res.json({ courses: rows });
  } catch (error) {
    console.error('Public courses query failed:', error);
    res.status(500).json({ error: 'ไม่สามารถโหลดรายการหลักสูตรได้ในขณะนี้' });
  }
});

coursesRouter.get('/courses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const isAdminLike = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    let rows = await db.select().from(courses).orderBy(asc(courses.startAt));

    if (!isAdminLike && user.role === 'USER') {
      rows = rows.filter((c) => c.status === 'OPEN' || c.status === 'CLOSED');
    }

    if (isAdminLike) {
      const hydrated = await hydrateCoursesWithStaff(rows);
      res.json({ courses: hydrated });
      return;
    }

    if (user.role === 'STAFF') {
      const assignedIds = await getAssignedCourseIdsForStaff(user.id);
      res.json({
        courses: rows.map((c) => ({
          ...c,
          assignedStaffIds: assignedIds.includes(c.id) ? [user.id] : [],
        })),
      });
      return;
    }

    res.json({ courses: rows });
  } catch (error) {
    console.error('Failed to load courses:', error);
    res.status(500).json({ error: 'ไม่สามารถโหลดข้อมูลหลักสูตรได้' });
  }
});

coursesRouter.post('/courses', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const parsed = courseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลหลักสูตรไม่ถูกต้อง' });
    return;
  }

  const startAt = new Date(parsed.data.startAt);
  const endAt = new Date(parsed.data.endAt);
  if (endAt <= startAt) {
    res.status(400).json({ error: 'วันที่สิ้นสุดต้องอยู่หลังวันที่เริ่มต้น' });
    return;
  }

  if (parsed.data.coverImage && !parsed.data.coverImage.startsWith('/src/assets/') && !isSafeHttpUrl(parsed.data.coverImage)) {
    res.status(400).json({ error: 'ลิงก์รูปภาพหน้าปกไม่ถูกต้อง' });
    return;
  }

  const deadline = parsed.data.registrationDeadline ? new Date(parsed.data.registrationDeadline) : null;
  if (deadline && Number.isNaN(deadline.getTime())) {
    res.status(400).json({ error: 'วันปิดรับสมัครไม่ถูกต้อง' });
    return;
  }

  try {
    const [created] = await db
      .insert(courses)
      .values({
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        category: parsed.data.category,
        description: parsed.data.description ?? '',
        instructor: parsed.data.instructor ?? '',
        startAt,
        endAt,
        registrationDeadline: deadline,
        location: parsed.data.location,
        maxSeats: parsed.data.maxSeats,
        status: parsed.data.status as CourseStatus,
        coverImage: parsed.data.coverImage ?? '',
        createdBy: req.currentUser!.id,
      })
      .returning();

    await recordAuditLog({
      actor: req.currentUser!,
      action: 'COURSE_CREATE',
      targetType: 'COURSE',
      targetId: created.code,
      detail: `สร้างหลักสูตร ${created.name}`,
      afterData: { code: created.code, name: created.name, maxSeats: created.maxSeats, status: created.status },
      ipOrDevice: getClientMeta(req),
    });

    res.status(201).json({ course: { ...created, assignedStaffIds: [], assignedStaff: [] } });
  } catch (error: unknown) {
    const pgErr = error as { code?: string };
    if (pgErr?.code === '23505') {
      res.status(409).json({ error: 'รหัสหลักสูตรนี้มีอยู่ในระบบแล้ว' });
      return;
    }
    console.error('Failed to create course:', error);
    res.status(500).json({ error: 'ไม่สามารถสร้างหลักสูตรได้' });
  }
});

coursesRouter.patch('/courses/:id', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const courseId = parsePositiveInt(req.params.id);
  if (!courseId) {
    res.status(400).json({ error: 'รหัสหลักสูตรไม่ถูกต้อง' });
    return;
  }

  const parsed = courseUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลแก้ไขไม่ถูกต้อง' });
    return;
  }

  try {
    const [existing] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบหลักสูตรที่ระบุ' });
      return;
    }

    const nextStart = parsed.data.startAt ? new Date(parsed.data.startAt) : existing.startAt;
    const nextEnd = parsed.data.endAt ? new Date(parsed.data.endAt) : existing.endAt;
    if (nextEnd <= nextStart) {
      res.status(400).json({ error: 'วันที่สิ้นสุดต้องอยู่หลังวันที่เริ่มต้น' });
      return;
    }

    const nextMaxSeats = parsed.data.maxSeats ?? existing.maxSeats;
    if (nextMaxSeats < existing.registeredCount) {
      res.status(400).json({ error: `ไม่สามารถลดจำนวนที่นั่งต่ำกว่าผู้ที่อนุมัติแล้ว (${existing.registeredCount} ที่นั่ง)` });
      return;
    }

    const nextCoverImage = parsed.data.coverImage !== undefined ? parsed.data.coverImage : existing.coverImage;
    if (nextCoverImage && !nextCoverImage.startsWith('/src/assets/') && !isSafeHttpUrl(nextCoverImage)) {
      res.status(400).json({ error: 'ลิงก์รูปภาพหน้าปกไม่ถูกต้อง' });
      return;
    }

    const [updated] = await db
      .update(courses)
      .set({
        code: parsed.data.code ? parsed.data.code.toUpperCase() : existing.code,
        name: parsed.data.name ?? existing.name,
        category: parsed.data.category ?? existing.category,
        description: parsed.data.description ?? existing.description,
        instructor: parsed.data.instructor ?? existing.instructor,
        startAt: nextStart,
        endAt: nextEnd,
        registrationDeadline:
          parsed.data.registrationDeadline === undefined
            ? existing.registrationDeadline
            : parsed.data.registrationDeadline
              ? new Date(parsed.data.registrationDeadline)
              : null,
        location: parsed.data.location ?? existing.location,
        maxSeats: nextMaxSeats,
        status: (parsed.data.status ?? existing.status) as CourseStatus,
        coverImage: nextCoverImage,
        updatedAt: new Date(),
      })
      .where(eq(courses.id, courseId))
      .returning();

    await recordAuditLog({
      actor: req.currentUser!,
      action: 'COURSE_UPDATE',
      targetType: 'COURSE',
      targetId: updated.code,
      detail: `แก้ไขหลักสูตร ${updated.name}`,
      beforeData: { name: existing.name, maxSeats: existing.maxSeats, status: existing.status, location: existing.location },
      afterData: { name: updated.name, maxSeats: updated.maxSeats, status: updated.status, location: updated.location },
      ipOrDevice: getClientMeta(req),
    });

    const [hydrated] = await hydrateCoursesWithStaff([updated]);
    res.json({ course: hydrated });
  } catch (error: unknown) {
    const pgErr = error as { code?: string };
    if (pgErr?.code === '23505') {
      res.status(409).json({ error: 'รหัสหลักสูตรนี้มีอยู่ในระบบแล้ว' });
      return;
    }
    console.error('Failed to update course:', error);
    res.status(500).json({ error: 'ไม่สามารถแก้ไขข้อมูลหลักสูตรได้' });
  }
});

coursesRouter.delete('/courses/:id', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const courseId = parsePositiveInt(req.params.id);
  if (!courseId) {
    res.status(400).json({ error: 'รหัสหลักสูตรไม่ถูกต้อง' });
    return;
  }
  try {
    const [existing] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบหลักสูตร' });
      return;
    }
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(registrations)
      .where(eq(registrations.courseId, courseId));

    if (count > 0) {
      res.status(409).json({ error: `ไม่สามารถลบหลักสูตรที่มีผู้ลงทะเบียนแล้ว ${count} รายการ (แนะนำให้เปลี่ยนสถานะเป็น "ปิดรับสมัคร" แทน)` });
      return;
    }

    await db.delete(courses).where(eq(courses.id, courseId));
    await recordAuditLog({
      actor: req.currentUser!,
      action: 'COURSE_DELETE',
      targetType: 'COURSE',
      targetId: existing.code,
      detail: `ลบหลักสูตร ${existing.name}`,
      beforeData: { code: existing.code, name: existing.name },
      ipOrDevice: getClientMeta(req),
    });
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete course:', error);
    res.status(500).json({ error: 'ไม่สามารถลบหลักสูตรได้' });
  }
});

coursesRouter.post('/courses/:id/staff', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  const courseId = parsePositiveInt(req.params.id);
  if (!courseId) {
    res.status(400).json({ error: 'รหัสหลักสูตรไม่ถูกต้อง' });
    return;
  }
  const parsed = staffAssignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'รายการเจ้าหน้าที่ไม่ถูกต้อง' });
    return;
  }

  try {
    const [course] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
    if (!course) {
      res.status(404).json({ error: 'ไม่พบหลักสูตร' });
      return;
    }

    const uniqueUserIds = Array.from(new Set(parsed.data.userIds));
    await db.transaction(async (tx) => {
      await tx.delete(courseStaffAssignments).where(eq(courseStaffAssignments.courseId, courseId));
      if (uniqueUserIds.length > 0) {
        const validStaff = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(inArray(users.id, uniqueUserIds), inArray(users.role, ['STAFF', 'ADMIN', 'SUPER_ADMIN'])));
        if (validStaff.length > 0) {
          await tx.insert(courseStaffAssignments).values(
            validStaff.map((s) => ({ courseId, userId: s.id })),
          );
        }
      }
    });

    await recordAuditLog({
      actor: req.currentUser!,
      action: 'STAFF_ASSIGN',
      targetType: 'COURSE',
      targetId: course.code,
      detail: `ปรับปรุงเจ้าหน้าที่ตรวจสอบประจำหลักสูตร ${course.name}`,
      afterData: { staffUserIds: uniqueUserIds },
      ipOrDevice: getClientMeta(req),
    });

    const [hydrated] = await hydrateCoursesWithStaff([course]);
    res.json({ course: hydrated });
  } catch (error) {
    console.error('Failed to assign staff:', error);
    res.status(500).json({ error: 'ไม่สามารถกำหนดเจ้าหน้าที่ประจำหลักสูตรได้' });
  }
});
