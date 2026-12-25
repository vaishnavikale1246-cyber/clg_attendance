import { Router, type Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { students, teachers, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { hashPassword, signSessionToken, verifyPassword } from '../lib/security.ts';
import {
  loadAuthUserById,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import { logAudit } from '../db/audit.ts';

const router = Router();

// Simple in-memory rate limiter for login attempts (per IP)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(4).max(128),
  rememberMe: z.boolean().optional(),
});

const profileUpdateSchema = z.object({
  mobile: z.string().trim().max(20).optional().nullable(),
  fullName: z.string().trim().min(2).max(120).optional(),
});

router.post('/login', async (req, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkLoginRateLimit(ip)) {
    res.status(429).json({
      error: 'Too many sign-in attempts. Please wait a minute and try again.',
    });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }

  try {
    const email = parsed.data.email.toLowerCase();
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = rows[0];
    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({
        error: 'Invalid email or password. You can also sign in with Google.',
      });
      return;
    }

    if (user.status !== 'ACTIVE') {
      res.status(403).json({
        error: 'Your account is currently inactive. Contact the Computer Science HOD.',
      });
      return;
    }

    await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    const ttl = parsed.data.rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 12;
    const token = signSessionToken(user.id, user.email, user.role, ttl);
    const authUser = await loadAuthUserById(user.id);

    await logAudit({
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      actionType: 'LOGIN',
      entityType: 'USER',
      entityId: user.id,
      summary: `${user.fullName} signed in with email credentials.`,
    });

    res.json({ token, user: authUser });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Unable to complete sign-in right now.' });
  }
});

router.post('/google', async (req, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Google sign-in token.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Empty Google sign-in token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email ?? '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Google account did not provide an email address.' });
      return;
    }

    const displayName = decoded.name?.trim() || email.split('@')[0];
    const avatarUrl = decoded.picture || null;

    // Look up existing user by uid or email
    const existingByUid = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    const existingByEmail = existingByUid[0]
      ? existingByUid
      : await db.select().from(users).where(eq(users.email, email)).limit(1);

    let userId: number;

    if (existingByEmail[0]) {
      const existing = existingByEmail[0];
      if (existing.status !== 'ACTIVE') {
        res.status(403).json({
          error: 'Your account is currently inactive. Contact the Computer Science HOD.',
        });
        return;
      }
      await db
        .update(users)
        .set({
          uid: decoded.uid,
          avatarUrl: avatarUrl ?? existing.avatarUrl,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id));
      userId = existing.id;
    } else {
      // Determine role strictly server-side: never trust client role input
      const adminCountRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.role, 'ADMIN'));
      const adminCount = Number(adminCountRows[0]?.count ?? 0);

      const matchedStudent = await db
        .select({ id: students.id, fullName: students.fullName })
        .from(students)
        .where(eq(students.email, email))
        .limit(1);

      const role: 'ADMIN' | 'STUDENT' = adminCount === 0 ? 'ADMIN' : 'STUDENT';
      const fullName = matchedStudent[0]?.fullName || displayName;

      const [inserted] = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email,
          fullName,
          role,
          status: 'ACTIVE',
          avatarUrl,
          lastLoginAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.email,
          set: { uid: decoded.uid, lastLoginAt: new Date(), updatedAt: new Date() },
        })
        .returning({ id: users.id });

      userId = inserted.id;

      if (matchedStudent[0]) {
        await db
          .update(students)
          .set({ userId })
          .where(eq(students.id, matchedStudent[0].id));
      }
    }

    const authUser = await loadAuthUserById(userId);
    if (!authUser) {
      res.status(500).json({ error: 'Unable to load account profile.' });
      return;
    }

    await logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      actionType: 'LOGIN_GOOGLE',
      entityType: 'USER',
      entityId: authUser.id,
      summary: `${authUser.fullName} signed in with Google.`,
    });

    res.json({ user: authUser });
  } catch (err) {
    console.error('Google auth verification error:', err);
    res.status(401).json({ error: 'Google sign-in could not be verified.' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    let previewOptions: {
      teachers: Array<{ id: number; name: string; employeeCode: string }>;
      students: Array<{ id: number; name: string; prn: string; rollNumber: string }>;
    } | null = null;

    if (authUser.role === 'ADMIN') {
      const teacherList = await db
        .select({
          id: teachers.id,
          name: users.fullName,
          employeeCode: teachers.employeeCode,
        })
        .from(teachers)
        .innerJoin(users, eq(teachers.userId, users.id));

      const studentList = await db
        .select({
          id: students.id,
          name: students.fullName,
          prn: students.prn,
          rollNumber: students.rollNumber,
        })
        .from(students)
        .limit(30);

      previewOptions = { teachers: teacherList, students: studentList };
    }

    res.json({ user: authUser, previewOptions });
  } catch (err) {
    console.error('Error fetching /api/auth/me:', err);
    res.status(500).json({ error: 'Unable to load session profile.' });
  }
});

router.patch('/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details provided.' });
    return;
  }

  try {
    const authUser = req.authUser!;
    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.mobile !== undefined) {
      updates.mobile = parsed.data.mobile;
    }
    // Students can update mobile only; Admin/Teacher can also adjust fullName
    if (parsed.data.fullName && authUser.role !== 'STUDENT') {
      updates.fullName = parsed.data.fullName;
    }

    await db.update(users).set(updates).where(eq(users.id, authUser.id));

    if (authUser.studentId && parsed.data.mobile !== undefined) {
      await db
        .update(students)
        .set({ mobile: parsed.data.mobile })
        .where(eq(students.id, authUser.studentId));
    }

    const updated = await loadAuthUserById(authUser.id);
    res.json({ user: updated });
  } catch (err) {
    console.error('Profile update failed:', err);
    res.status(500).json({ error: 'Could not update profile.' });
  }
});

router.post('/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  try {
    const passwordHash = hashPassword(parsed.data.newPassword);
    await db
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, req.authUser!.id));
    res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (err) {
    console.error('Password change error:', err);
    res.status(500).json({ error: 'Could not update password.' });
  }
});

router.post('/logout', (_req, res: Response) => {
  res.json({ ok: true });
});

export default router;
