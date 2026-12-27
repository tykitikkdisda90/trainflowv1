import crypto from 'node:crypto';
import type express from 'express';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { courses, courseStaffAssignments, users } from '../db/schema.ts';

export const THAI_PHONE_REGEX = /^(\+66|0)[0-9]{8,9}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isSafeHttpUrl(value: string): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getClientMeta(req: express.Request): string {
  const ip = (req.ip || '').toString().slice(0, 64);
  const ua = (req.headers['user-agent'] || '').toString().slice(0, 120);
  return [ip, ua].filter(Boolean).join(' | ');
}

export function normalizePhone(raw: string): string {
  return raw.replaceAll(/[\s\-()]/g, '');
}

export function csvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${trimmed.replaceAll('"', '""')}"`;
}

export function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function generateRegCode(): string {
  const year = new Date().getFullYear() + 543;
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `REG-${year}-${rand}`;
}

export function generateQrToken(): string {
  return `TF-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
}

export async function getAssignedCourseIdsForStaff(userId: number): Promise<number[]> {
  const rows = await db
    .select({ courseId: courseStaffAssignments.courseId })
    .from(courseStaffAssignments)
    .where(eq(courseStaffAssignments.userId, userId));
  return rows.map((r) => r.courseId);
}

export async function hydrateCoursesWithStaff(courseRows: Array<typeof courses.$inferSelect>) {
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
