import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { users, type User } from './schema.ts';

const DEFAULT_OWNER_EMAIL = 'thawatchai.disda@gmail.com';

export function getBootstrapSuperAdminEmail(): string {
  const configured = process.env['SUPER_ADMIN_EMAIL']?.trim().toLowerCase();
  return configured || DEFAULT_OWNER_EMAIL;
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string,
): Promise<User> {
  const normalizedEmail = email.trim().toLowerCase();
  const safeName = (displayName || '').trim() || normalizedEmail.split('@')[0] || 'ผู้ใช้งาน';
  const bootstrapAdmin = getBootstrapSuperAdminEmail();
  const isBootstrapAdmin = normalizedEmail === bootstrapAdmin;

  try {
    const existing = await db
      .select()
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    if (existing[0]) {
      const current = existing[0];
      const nextRole =
        isBootstrapAdmin && current.role !== 'SUPER_ADMIN' ? 'SUPER_ADMIN' : current.role;
      const shouldUpdate =
        current.email !== normalizedEmail ||
        (!current.fullName && safeName) ||
        nextRole !== current.role;

      if (!shouldUpdate) {
        return current;
      }

      const [updated] = await db
        .update(users)
        .set({
          email: normalizedEmail,
          fullName: current.fullName || safeName,
          role: nextRole,
          updatedAt: new Date(),
        })
        .where(eq(users.id, current.id))
        .returning();
      return updated;
    }

    // Check if an account with the same email already exists (e.g., pre-created)
    const byEmail = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);

    if (byEmail[0]) {
      const [linked] = await db
        .update(users)
        .set({
          uid,
          fullName: byEmail[0].fullName || safeName,
          role: isBootstrapAdmin ? 'SUPER_ADMIN' : byEmail[0].role,
          updatedAt: new Date(),
        })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      return linked;
    }

    const [inserted] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: safeName,
        role: isBootstrapAdmin ? 'SUPER_ADMIN' : 'USER',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          updatedAt: new Date(),
        },
      })
      .returning();

    return inserted;
  } catch (error) {
    console.error('Database user sync failed:', error);
    throw new Error('ไม่สามารถตรวจสอบข้อมูลผู้ใช้งานได้ในขณะนี้', { cause: error });
  }
}
