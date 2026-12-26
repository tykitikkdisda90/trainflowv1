import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';
import type { User } from '../db/schema.ts';
import type { UserRole } from '../types.ts';

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  currentUser?: User;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน (Missing token)' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'โทเคนการยืนยันตัวตนไม่ถูกต้อง' });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่อีกครั้ง' });
    return;
  }

  try {
    const email = decoded.email ?? '';
    if (!email) {
      res.status(401).json({ error: 'ไม่พบอีเมลในบัญชี Google ของคุณ' });
      return;
    }
    const dbUser = await getOrCreateUser(decoded.uid, email, decoded.name);
    if (dbUser.accountStatus === 'SUSPENDED') {
      res.status(403).json({ error: 'บัญชีของคุณถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ' });
      return;
    }
    req.firebaseUser = decoded;
    req.currentUser = dbUser;
    next();
  } catch (error) {
    console.error('Database error during auth user sync:', error);
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในการตรวจสอบข้อมูลบัญชี' });
  }
};

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.currentUser;
    if (!user) {
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' });
      return;
    }
    if (!allowedRoles.includes(user.role as UserRole)) {
      res.status(403).json({ error: 'คุณไม่มีสิทธิ์ดำเนินการนี้ตามบทบาทผู้ใช้งาน (RBAC)' });
      return;
    }
    next();
  };
}
