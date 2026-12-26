import { db } from './index.ts';
import { auditLogs, type User } from './schema.ts';

export interface AuditInput {
  actor?: Pick<User, 'id' | 'email' | 'role'> | null;
  action: string;
  targetType: string;
  targetId?: string | number;
  detail: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  ipOrDevice?: string;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      userId: input.actor?.id ?? null,
      actorEmail: input.actor?.email ?? 'system',
      actorRole: input.actor?.role ?? 'SYSTEM',
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId !== undefined ? String(input.targetId) : '',
      detail: input.detail,
      beforeData: input.beforeData ?? null,
      afterData: input.afterData ?? null,
      ipOrDevice: (input.ipOrDevice ?? '').slice(0, 200),
    });
  } catch (error) {
    console.error('Failed to record audit log:', error);
  }
}
