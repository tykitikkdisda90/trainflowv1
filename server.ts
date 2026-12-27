import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  auditLogs,
  courses,
  courseStaffAssignments,
  registrations,
  users,
} from './src/db/schema.ts';
import { recordAuditLog } from './src/db/audit.ts';
import { seedSampleData } from './src/db/seed.ts';
import { requireAuth, requireRole, type AuthRequest } from './src/middleware/auth.ts';
import { dispatchApprovalEmail, isEmailProviderConfigured } from './src/lib/email.ts';
import type { CourseStatus, RegistrationStatus, UserRole } from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  }),
);
app.use(express.json({ limit: '1mb' }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 150,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) => req.path === '/health',
  message: { error: 'มีการเรียกใช้งาน API บ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง' },
});

const registrationWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'มีการส่งคำขอลงทะเบียนถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง' },
});

app.use('/api', apiLimiter);
app.post('/api/registrations', registrationWriteLimiter);
app.post('/api/registrations/validate', registrationWriteLimiter);

// Optional CORS support when frontend (e.g. Vercel) calls backend directly across origins
const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (allowedOrigins.length > 0) {
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
}

// --- Security & Validation Helpers ---

function isSafeHttpUrl(value: string): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getClientMeta(req: express.Request): string {
  const ip = (req.ip || '').toString().slice(0, 64);
  const ua = (req.headers['user-agent'] || '').toString().slice(0, 120);
  return [ip, ua].filter(Boolean).join(' | ');
}

function normalizePhone(raw: string): string {
  return raw.replaceAll(/[\s\-()]/g, '');
}

const THAI_PHONE_REGEX = /^(\+66|0)[0-9]{8,9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function csvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${trimmed.replaceAll('"', '""')}"`;
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function generateRegCode(): string {
  const year = new Date().getFullYear() + 543; // Buddhist year
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `REG-${year}-${rand}`;
}

function generateQrToken(): string {
  return `TF-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
}

async function getAssignedCourseIdsForStaff(userId: number): Promise<number[]> {
  const rows = await db
    .select({ courseId: courseStaffAssignments.courseId })
    .from(courseStaffAssignments)
    .where(eq(courseStaffAssignments.userId, userId));
  return rows.map((r) => r.courseId);
}

async function hydrateCoursesWithStaff(courseRows: Array<typeof courses.$inferSelect>) {
  if (courseRows.length === 0) return [];
  const ids = courseRows.map((c) => c.id);
  const assignments = await db
    .select({
      courseId: courseStaffAssignments.courseId,
      userId: users.id,
      fullName: users.fullName,
      email: users.email,
    })
    .from(courseStaffAssignments)
    .innerJoin(users, eq(courseStaffAssignments.userId, users.id))
    .where(inArray(courseStaffAssignments.courseId, ids));

  const map = new Map<number, Array<{ id: number; fullName: string; email: string }>>();
  for (const row of assignments) {
    const list = map.get(row.courseId) ?? [];
    list.push({ id: row.userId, fullName: row.fullName, email: row.email });
    map.set(row.courseId, list);
  }

  return courseRows.map((c) => {
    const staff = map.get(c.id) ?? [];
    return {
      ...c,
      assignedStaffIds: staff.map((s) => s.id),
      assignedStaff: staff,
    };
  });
}

// --- Zod Schemas ---

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2, 'กรุณากรอกชื่อ-นามสกุล').max(150),
  phone: z.string().trim().max(30).optional(),
  company: z.string().trim().max(150).optional(),
  position: z.string().trim().max(120).optional(),
  pdpaConsent: z.boolean().optional(),
});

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

// Explicit schema without .default() so partial PATCH never resets omitted fields in Zod v4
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

const roleUpdateSchema = z.object({
  role: z.enum(['USER', 'STAFF', 'ADMIN', 'SUPER_ADMIN']),
});

const accountStatusSchema = z.object({
  accountStatus: z.enum(['ACTIVE', 'SUSPENDED']),
});

const staffAssignSchema = z.object({
  userIds: z.array(z.coerce.number().int().positive()).max(50),
});

// =========================================================================
// Public Routes (No Applicant PII Exposed)
// =========================================================================

app.get('/api/public/courses', async (_req, res) => {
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

// =========================================================================
// Authenticated User Profile
// =========================================================================

app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  const user = req.currentUser!;
  res.json({ user, emailConfigured: isEmailProviderConfigured() });
});

app.patch('/api/me', requireAuth, async (req: AuthRequest, res) => {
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

// =========================================================================
// Courses Management
// =========================================================================

app.get('/api/courses', requireAuth, async (req: AuthRequest, res) => {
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

app.post('/api/courses', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

app.patch('/api/courses/:id', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

app.delete('/api/courses/:id', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

app.post('/api/courses/:id/staff', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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
    res.status(500).json({ error: 'ไม่สามารถกำหนดเจ้าหน้าที่ผู้ตรวจสอบได้' });
  }
});

// =========================================================================
// Registrations & Approval Workflow
// =========================================================================

app.post('/api/registrations/validate', requireAuth, async (req: AuthRequest, res) => {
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

app.get('/api/registrations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const emailFilter = typeof req.query.emailStatus === 'string' ? req.query.emailStatus.trim() : '';
    const courseFilter = typeof req.query.courseId === 'string' ? parsePositiveInt(req.query.courseId) : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const conditions = [];

    if (user.role === 'USER') {
      conditions.push(eq(registrations.userId, user.id));
    } else if (user.role === 'STAFF') {
      const assignedIds = await getAssignedCourseIdsForStaff(user.id);
      if (assignedIds.length === 0) {
        res.json({ registrations: [], staffHasNoAssignments: true });
        return;
      }
      conditions.push(inArray(registrations.courseId, assignedIds));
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

app.post('/api/registrations', requireAuth, async (req: AuthRequest, res) => {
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

      // Update applicant profile convenience fields + PDPA timestamp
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

app.patch('/api/registrations/:id', requireAuth, async (req: AuthRequest, res) => {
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

app.post('/api/registrations/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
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

app.post('/api/registrations/:id/review', requireAuth, requireRole('STAFF', 'ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

app.post('/api/registrations/:id/approve', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

      // Atomic seat capacity reservation preventing concurrent overbooking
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

    // Attempt email dispatch outside transaction (honest Resend or PENDING queue)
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

app.post('/api/registrations/:id/reject', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

app.post('/api/registrations/:id/complete', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

app.post('/api/registrations/:id/retry-email', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

// =========================================================================
// Dashboard KPI & SLA Metrics (Real DB Timestamps)
// =========================================================================

app.get('/api/dashboard/metrics', requireAuth, requireRole('STAFF', 'ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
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
        waitingValidation: allRegs.filter((r) => r.status === 'WAITING_VALIDATION').length,
        waitingApproval: allRegs.filter((r) => r.status === 'WAITING_APPROVAL').length,
        approved: allRegs.filter((r) => r.status === 'APPROVED').length,
        rejected: allRegs.filter((r) => r.status === 'REJECTED').length,
        completed: allRegs.filter((r) => r.status === 'COMPLETED').length,
        cancelled: allRegs.filter((r) => r.status === 'CANCELLED').length,
        emailPending: allRegs.filter((r) => r.emailStatus === 'PENDING' && (r.status === 'APPROVED' || r.status === 'REJECTED')).length,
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

// =========================================================================
// Export CSV (Thai Excel UTF-8 BOM + Formula Injection Protection)
// =========================================================================

app.get('/api/reports/registrations.csv', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        regCode: registrations.regCode,
        courseCode: courses.code,
        courseName: courses.name,
        applicantName: registrations.applicantName,
        applicantEmail: registrations.applicantEmail,
        applicantPhone: registrations.applicantPhone,
        company: registrations.company,
        position: registrations.position,
        status: registrations.status,
        emailStatus: registrations.emailStatus,
        submittedAt: registrations.submittedAt,
        reviewedAt: registrations.reviewedAt,
        approvedAt: registrations.approvedAt,
        rejectReason: registrations.rejectReason,
        qrToken: registrations.qrToken,
      })
      .from(registrations)
      .innerJoin(courses, eq(registrations.courseId, courses.id))
      .orderBy(desc(registrations.submittedAt));

    const header = [
      'รหัสใบสมัคร',
      'รหัสหลักสูตร',
      'ชื่อหลักสูตร',
      'ชื่อ-นามสกุล',
      'อีเมล',
      'เบอร์โทร',
      'บริษัท/หน่วยงาน',
      'ตำแหน่ง',
      'สถานะคำขอ',
      'สถานะอีเมล',
      'เวลาที่สมัคร',
      'เวลาที่ตรวจสอบ',
      'เวลาที่อนุมัติ/ปฏิเสธ',
      'เหตุผลปฏิเสธ',
      'รหัสเช็กอิน QR',
    ];

    const lines = [
      header.map(csvCell).join(','),
      ...rows.map((r) =>
        [
          r.regCode,
          r.courseCode,
          r.courseName,
          r.applicantName,
          r.applicantEmail,
          r.applicantPhone,
          r.company,
          r.position,
          r.status,
          r.emailStatus,
          r.submittedAt?.toISOString() ?? '',
          r.reviewedAt?.toISOString() ?? '',
          r.approvedAt?.toISOString() ?? '',
          r.rejectReason,
          r.qrToken,
        ]
          .map(csvCell)
          .join(','),
      ),
    ];

    await recordAuditLog({
      actor: req.currentUser!,
      action: 'EXPORT_CSV',
      targetType: 'REPORT',
      targetId: 'registrations.csv',
      detail: `ส่งออกรายงานใบสมัครทั้งหมด ${rows.length} รายการ`,
      ipOrDevice: getClientMeta(req),
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="training-registrations-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (error) {
    console.error('Failed to export CSV:', error);
    res.status(500).json({ error: 'ไม่สามารถส่งออกไฟล์ CSV ได้' });
  }
});

// =========================================================================
// Admin Users & RBAC Management
// =========================================================================

app.get('/api/users', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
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

app.patch('/api/users/:id/role', requireAuth, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

app.patch('/api/users/:id/status', requireAuth, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res) => {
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

// =========================================================================
// Append-Only Audit Logs (Read-Only API)
// =========================================================================

app.get('/api/audit-logs', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const limitRaw = Number(req.query.limit || 100);
    const limit = Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 10), 300) : 100;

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

// Health endpoint with live PostgreSQL connectivity check
app.get('/api/health', async (_req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.json({ status: 'ok', db: 'connected' });
  } catch (error) {
    console.error('Health check database probe failed:', error);
    res.status(503).json({ status: 'error', db: 'disconnected' });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'ไม่พบ API ที่เรียกใช้งาน' });
});

// Malformed JSON or unexpected Express middleware error handler
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' });
    return;
  }
  if (req.path.startsWith('/api')) {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
    return;
  }
  next(err);
});

// --- Vite Dev Middleware / Production Static Assets ---

async function startServer() {
  try {
    const seedResult = await seedSampleData({ onlyIfEmpty: true });
    if (!seedResult.skipped) {
      console.log(
        `Seeded ${seedResult.coursesInserted} courses and ${seedResult.registrationsInserted} registrations.`,
      );
    }
  } catch (err) {
    console.warn('Auto-seed skipped due to database error:', err);
  }

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get(/.*/, (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`TrainFlow TH server listening on http://0.0.0.0:${port}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}

export { app };
export default app;
