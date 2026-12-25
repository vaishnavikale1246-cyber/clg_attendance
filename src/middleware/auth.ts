import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/security.ts';
import { db } from '../db/index.ts';
import { students, teachers, users } from '../db/schema.ts';

export type UserRole = 'ADMIN' | 'TEACHER' | 'STUDENT';

export interface AuthUser {
  id: number;
  uid: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  status: 'ACTIVE' | 'INACTIVE';
  mobile: string | null;
  avatarUrl: string | null;
  teacherId: number | null;
  studentId: number | null;
}

export interface AuthRequest extends Request {
  authUser?: AuthUser;
}

export async function loadAuthUserById(userId: number): Promise<AuthUser | null> {
  const rows = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      status: users.status,
      mobile: users.mobile,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const user = rows[0];
  if (!user || user.status !== 'ACTIVE') return null;

  const teacherRow =
    user.role === 'TEACHER'
      ? (
          await db
            .select({ id: teachers.id })
            .from(teachers)
            .where(eq(teachers.userId, user.id))
            .limit(1)
        )[0]
      : undefined;

  let studentRow =
    user.role === 'STUDENT'
      ? (
          await db
            .select({ id: students.id })
            .from(students)
            .where(eq(students.userId, user.id))
            .limit(1)
        )[0]
      : undefined;

  if (!studentRow && user.role === 'STUDENT') {
    studentRow = (
      await db
        .select({ id: students.id })
        .from(students)
        .where(eq(students.email, user.email))
        .limit(1)
    )[0];
  }

  return {
    ...user,
    teacherId: teacherRow?.id ?? null,
    studentId: studentRow?.id ?? null,
  };
}

export async function resolveBearerToken(token: string): Promise<AuthUser | null> {
  // 1. Check server-signed JWT first
  const jwtPayload = verifySessionToken(token);
  if (jwtPayload) {
    return await loadAuthUserById(jwtPayload.userId);
  }

  // 2. Otherwise verify Firebase ID token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const byUid = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    if (byUid[0]) {
      return await loadAuthUserById(byUid[0].id);
    }

    if (decoded.email) {
      const byEmail = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, decoded.email.toLowerCase()))
        .limit(1);
      if (byEmail[0]) {
        return await loadAuthUserById(byEmail[0].id);
      }
    }
    return null;
  } catch {
    return null;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  try {
    const authUser = await resolveBearerToken(token);
    if (!authUser) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    req.authUser = authUser;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Unable to verify authentication right now.' });
  }
};

export const requireRole =
  (...allowed: UserRole[]) =>
  (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'Access denied. You do not have permission for this resource.',
      });
      return;
    }
    next();
  };
