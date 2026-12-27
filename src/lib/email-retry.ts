import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { courses, registrations } from '../db/schema.ts';
import { recordAuditLog } from '../db/audit.ts';
import { dispatchApprovalEmail, isEmailProviderConfigured } from './email.ts';

const MAX_AUTO_RETRIES = 5;

export async function retryPendingAndFailedEmails(): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  if (!isEmailProviderConfigured()) {
    return { processed: 0, sent: 0, failed: 0 };
  }

  const candidates = await db
    .select({
      reg: registrations,
      courseName: courses.name,
      courseCode: courses.code,
      courseLocation: courses.location,
      courseStartAt: courses.startAt,
    })
    .from(registrations)
    .innerJoin(courses, eq(registrations.courseId, courses.id))
    .where(
      and(
        inArray(registrations.status, ['APPROVED', 'REJECTED']),
        inArray(registrations.emailStatus, ['PENDING', 'FAILED']),
        lt(registrations.emailRetryCount, MAX_AUTO_RETRIES),
      ),
    )
    .limit(20);

  let sent = 0;
  let failed = 0;

  for (const row of candidates) {
    const decision = row.reg.status as 'APPROVED' | 'REJECTED';
    const result = await dispatchApprovalEmail({
      to: row.reg.applicantEmail,
      applicantName: row.reg.applicantName,
      courseName: row.courseName,
      courseCode: row.courseCode,
      regCode: row.reg.regCode,
      decision,
      rejectReason: row.reg.rejectReason,
      qrToken: row.reg.qrToken,
      location: row.courseLocation,
      startAt: row.courseStartAt.toLocaleString('th-TH'),
    });

    await db
      .update(registrations)
      .set({
        emailStatus: result.status,
        emailLastError: result.error,
        emailSentAt: result.sentAt,
        emailRetryCount: sql`${registrations.emailRetryCount} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(registrations.id, row.reg.id));

    if (result.status === 'SENT') {
      sent += 1;
    } else {
      failed += 1;
    }

    await recordAuditLog({
      actor: null,
      action: 'EMAIL_RETRY',
      targetType: 'REGISTRATION',
      targetId: row.reg.regCode,
      detail: `ระบบส่งอีเมลอัตโนมัติ (ผลลัพธ์: ${result.status})`,
      afterData: { emailStatus: result.status, retryCount: row.reg.emailRetryCount + 1 },
    });
  }

  return { processed: candidates.length, sent, failed };
}

export function startEmailRetryScheduler(intervalMs = 5 * 60 * 1000): NodeJS.Timeout {
  const timer = setInterval(() => {
    retryPendingAndFailedEmails().catch((err) => {
      console.error('Background email retry job failed:', err);
    });
  }, intervalMs);
  timer.unref();
  return timer;
}
