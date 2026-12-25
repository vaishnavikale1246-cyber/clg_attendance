import { Router, type Response } from 'express';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  academicYears,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  classes,
  classSubjects,
  courses,
  departments,
  divisions,
  holidays,
  leaveApplications,
  semesters,
  students,
  subjects,
  teacherAssignments,
  teachers,
  timetablePeriods,
  users,
} from '../db/schema.ts';
import { hashPassword } from '../lib/security.ts';
import {
  classesNeededFor75,
  computeAttendancePercentage,
  getAttendanceHealth,
} from '../lib/attendanceMath.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { createNotification, emitRealtimeEvent, logAudit } from '../db/audit.ts';

const router = Router();

// Shared authenticated metadata endpoint for dropdowns across portals
router.get('/meta', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [
      deptRows,
      courseRows,
      yearRows,
      semRows,
      classRows,
      divRows,
      subjectRows,
      teacherRows,
    ] = await Promise.all([
      db.select().from(departments).orderBy(departments.name),
      db.select().from(courses).orderBy(courses.name),
      db.select().from(academicYears).orderBy(desc(academicYears.label)),
      db.select().from(semesters).orderBy(semesters.number),
      db.select().from(classes).orderBy(classes.yearNumber),
      db.select().from(divisions).orderBy(divisions.classId, divisions.name),
      db.select().from(subjects).orderBy(subjects.code),
      db
        .select({
          id: teachers.id,
          userId: teachers.userId,
          employeeCode: teachers.employeeCode,
          designation: teachers.designation,
          qualification: teachers.qualification,
          joiningDate: teachers.joiningDate,
          departmentId: teachers.departmentId,
          fullName: users.fullName,
          email: users.email,
          mobile: users.mobile,
          status: users.status,
        })
        .from(teachers)
        .innerJoin(users, eq(teachers.userId, users.id))
        .orderBy(teachers.employeeCode),
    ]);

    res.json({
      departments: deptRows,
      courses: courseRows,
      academicYears: yearRows,
      semesters: semRows,
      classes: classRows,
      divisions: divRows,
      subjects: subjectRows,
      teachers: teacherRows,
    });
  } catch (err) {
    console.error('Failed to load metadata:', err);
    res.status(500).json({ error: 'Unable to load college reference data.' });
  }
});

// ADMIN DASHBOARD — 100% live PostgreSQL aggregations
router.get(
  '/dashboard/admin',
  requireAuth,
  requireRole('ADMIN'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const [
        studentCountRow,
        teacherCountRow,
        classCountRow,
        subjectCountRow,
        pendingLeavesRow,
        allSessions,
        allRecords,
        allClasses,
        allSubjects,
        allStudents,
        allTeachers,
        allTimetable,
        allHolidays,
        recentAudits,
      ] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(students)
          .where(eq(students.status, 'ACTIVE')),
        db.select({ count: sql<number>`count(*)::int` }).from(teachers),
        db.select({ count: sql<number>`count(*)::int` }).from(classes),
        db.select({ count: sql<number>`count(*)::int` }).from(subjects),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(leaveApplications)
          .where(eq(leaveApplications.status, 'PENDING')),
        db.select().from(attendanceSessions).orderBy(desc(attendanceSessions.sessionDate)),
        db.select().from(attendanceRecords),
        db.select().from(classes).orderBy(classes.yearNumber),
        db.select().from(subjects).orderBy(subjects.code),
        db.select().from(students).where(eq(students.status, 'ACTIVE')),
        db
          .select({ id: teachers.id, fullName: users.fullName })
          .from(teachers)
          .innerJoin(users, eq(teachers.userId, users.id)),
        db.select().from(timetablePeriods),
        db.select().from(holidays).orderBy(holidays.holidayDate),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10),
      ]);

      const sessionMap = new Map(allSessions.map((s) => [s.id, s]));
      const classMap = new Map(allClasses.map((c) => [c.id, c]));
      const subjectMap = new Map(allSubjects.map((s) => [s.id, s]));
      const teacherMap = new Map(allTeachers.map((t) => [t.id, t.fullName]));

      // Overall & Today's attendance
      const totalRecords = allRecords.length;
      const presentTotal = allRecords.filter((r) => r.status === 'PRESENT').length;
      const lateTotal = allRecords.filter((r) => r.status === 'LATE').length;
      const averagePercentage = computeAttendancePercentage(
        presentTotal,
        lateTotal,
        totalRecords
      );

      const latestDate = allSessions[0]?.sessionDate ?? '';
      const todayRecords = allRecords.filter((r) => {
        const s = sessionMap.get(r.sessionId);
        return s && s.sessionDate === latestDate;
      });
      const todayPercentage = computeAttendancePercentage(
        todayRecords.filter((r) => r.status === 'PRESENT').length,
        todayRecords.filter((r) => r.status === 'LATE').length,
        todayRecords.length
      );

      // Student-wise stats & Defaulter Radar (<75%)
      const studentStatsMap = new Map<
        number,
        { present: number; late: number; absent: number; total: number }
      >();
      for (const r of allRecords) {
        const bucket = studentStatsMap.get(r.studentId) ?? {
          present: 0,
          late: 0,
          absent: 0,
          total: 0,
        };
        bucket.total += 1;
        if (r.status === 'PRESENT') bucket.present += 1;
        else if (r.status === 'LATE') bucket.late += 1;
        else bucket.absent += 1;
        studentStatsMap.set(r.studentId, bucket);
      }

      const defaulters = allStudents
        .map((st) => {
          const stat = studentStatsMap.get(st.id) ?? {
            present: 0,
            late: 0,
            absent: 0,
            total: 0,
          };
          const pct = computeAttendancePercentage(stat.present, stat.late, stat.total);
          const cls = classMap.get(st.classId);
          return {
            id: st.id,
            fullName: st.fullName,
            prn: st.prn,
            rollNumber: st.rollNumber,
            classShortCode: cls?.shortCode ?? '',
            percentage: pct,
            health: getAttendanceHealth(pct),
            attended: stat.present + stat.late,
            total: stat.total,
            classesNeeded: classesNeededFor75(stat.present + stat.late, stat.total),
          };
        })
        .filter((st) => st.total > 0 && st.percentage < 75)
        .sort((a, b) => a.percentage - b.percentage);

      // Class-wise comparison
      const classWise = allClasses.map((cls) => {
        const clsRecords = allRecords.filter(
          (r) => sessionMap.get(r.sessionId)?.classId === cls.id
        );
        const p = clsRecords.filter((r) => r.status === 'PRESENT').length;
        const l = clsRecords.filter((r) => r.status === 'LATE').length;
        const a = clsRecords.filter((r) => r.status === 'ABSENT').length;
        return {
          classId: cls.id,
          shortCode: cls.shortCode,
          name: cls.name,
          percentage: computeAttendancePercentage(p, l, clsRecords.length),
          present: p,
          late: l,
          absent: a,
          totalSessions: allSessions.filter((s) => s.classId === cls.id).length,
          studentCount: allStudents.filter((st) => st.classId === cls.id).length,
        };
      });

      // Subject-wise stats
      const subjectWise = allSubjects.map((sub) => {
        const subRecords = allRecords.filter(
          (r) => sessionMap.get(r.sessionId)?.subjectId === sub.id
        );
        const p = subRecords.filter((r) => r.status === 'PRESENT').length;
        const l = subRecords.filter((r) => r.status === 'LATE').length;
        return {
          subjectId: sub.id,
          code: sub.code,
          name: sub.name,
          classShortCode: classMap.get(sub.classId)?.shortCode ?? '',
          type: sub.type,
          sessions: allSessions.filter((s) => s.subjectId === sub.id).length,
          percentage: computeAttendancePercentage(p, l, subRecords.length),
        };
      });

      // Date-wise trends & Heatmap
      const byDate = new Map<string, { present: number; late: number; absent: number; total: number }>();
      for (const r of allRecords) {
        const d = sessionMap.get(r.sessionId)?.sessionDate;
        if (!d) continue;
        const b = byDate.get(d) ?? { present: 0, late: 0, absent: 0, total: 0 };
        b.total += 1;
        if (r.status === 'PRESENT') b.present += 1;
        else if (r.status === 'LATE') b.late += 1;
        else b.absent += 1;
        byDate.set(d, b);
      }

      const trends = Array.from(byDate.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, b]) => ({
          date,
          label: date.slice(5),
          percentage: computeAttendancePercentage(b.present, b.late, b.total),
          present: b.present,
          late: b.late,
          absent: b.absent,
          total: b.total,
        }));

      // Today's timetable (based on server day or Monday if Sunday)
      const weekdays = [
        'Sunday',
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
        'Saturday',
      ];
      const todayName = weekdays[new Date().getDay()];
      const effectiveDay = todayName === 'Sunday' ? 'Monday' : todayName;

      const todayTimetable = allTimetable
        .filter((tp) => tp.dayOfWeek === effectiveDay)
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
        .map((tp) => ({
          id: tp.id,
          classShortCode: classMap.get(tp.classId)?.shortCode ?? '',
          subjectCode: subjectMap.get(tp.subjectId)?.code ?? '',
          subjectName: subjectMap.get(tp.subjectId)?.name ?? '',
          teacherName: teacherMap.get(tp.teacherId) ?? '',
          startTime: tp.startTime,
          endTime: tp.endTime,
          room: tp.room,
          sessionType: tp.sessionType,
          batchName: tp.batchName,
        }));

      // Smart Insights generated directly from database state
      const lowestSubject = [...subjectWise]
        .filter((s) => s.sessions > 0)
        .sort((a, b) => a.percentage - b.percentage)[0];
      const topClass = [...classWise].sort((a, b) => b.percentage - a.percentage)[0];

      const insights: Array<{ title: string; detail: string; tone: 'info' | 'warning' | 'success' }> = [];
      if (defaulters.length > 0) {
        insights.push({
          title: `${defaulters.length} students below 75% threshold`,
          detail: `${defaulters.filter((d) => d.percentage < 60).length} in critical zone (<60%) and ${defaulters.filter((d) => d.percentage >= 60).length} in warning zone (60–74%).`,
          tone: 'warning',
        });
      }
      if (lowestSubject) {
        insights.push({
          title: `Lowest subject: ${lowestSubject.code} (${lowestSubject.percentage}%)`,
          detail: `${lowestSubject.name} in ${lowestSubject.classShortCode} needs attention across upcoming lectures.`,
          tone: lowestSubject.percentage < 75 ? 'warning' : 'info',
        });
      }
      if (topClass) {
        insights.push({
          title: `Leading class: ${topClass.shortCode} (${topClass.percentage}%)`,
          detail: `${topClass.name} leads attendance consistency across ${topClass.totalSessions} conducted sessions.`,
          tone: 'success',
        });
      }

      res.json({
        kpis: {
          totalStudents: studentCountRow[0]?.count ?? 0,
          totalTeachers: teacherCountRow[0]?.count ?? 0,
          totalClasses: classCountRow[0]?.count ?? 0,
          totalSubjects: subjectCountRow[0]?.count ?? 0,
          todayAttendance: todayPercentage,
          latestSessionDate: latestDate,
          averageAttendance: averagePercentage,
          below75Count: defaulters.length,
          pendingLeaves: pendingLeavesRow[0]?.count ?? 0,
        },
        trends,
        classWise,
        subjectWise,
        defaulters,
        todayTimetableDay: effectiveDay,
        todayTimetable,
        upcomingHolidays: allHolidays.slice(0, 6),
        recentActivities: recentAudits,
        insights,
      });
    } catch (err) {
      console.error('Admin dashboard query failed:', err);
      res.status(500).json({ error: 'Failed to load admin analytics.' });
    }
  }
);

// --- DEPARTMENTS CRUD ---
router.post(
  '/departments',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      code: z.string().trim().min(2).max(20),
      description: z.string().trim().max(400).optional(),
      headName: z.string().trim().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid department name and code.' });
      return;
    }
    try {
      const [created] = await db
        .insert(departments)
        .values({
          ...parsed.data,
          code: parsed.data.code.toUpperCase(),
        })
        .returning();
      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'CREATE',
        entityType: 'DEPARTMENT',
        entityId: created.id,
        newValue: created,
        summary: `Added department ${created.name} (${created.code}).`,
      });
      res.status(201).json({ department: created });
    } catch (err) {
      console.error('Create department error:', err);
      res.status(409).json({ error: 'A department with that name or code already exists.' });
    }
  }
);

router.delete(
  '/departments/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid department ID.' });
      return;
    }
    try {
      await db.delete(departments).where(eq(departments.id, id));
      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'DELETE',
        entityType: 'DEPARTMENT',
        entityId: id,
        summary: `Removed department #${id}.`,
      });
      res.json({ ok: true });
    } catch {
      res.status(409).json({
        error: 'Cannot delete a department that has courses or teachers assigned.',
      });
    }
  }
);

// --- SUBJECTS CRUD ---
router.post(
  '/subjects',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      code: z.string().trim().min(2).max(20),
      name: z.string().trim().min(2).max(120),
      type: z.enum(['THEORY', 'PRACTICAL']).default('THEORY'),
      credits: z.number().int().min(1).max(10).default(4),
      classId: z.number().int().positive(),
      semesterId: z.number().int().positive(),
      teacherId: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid subject fields.' });
      return;
    }
    try {
      const [created] = await db
        .insert(subjects)
        .values({
          code: parsed.data.code.toUpperCase(),
          name: parsed.data.name,
          type: parsed.data.type,
          credits: parsed.data.credits,
          classId: parsed.data.classId,
          semesterId: parsed.data.semesterId,
        })
        .returning();

      const divRows = await db
        .select()
        .from(divisions)
        .where(eq(divisions.classId, parsed.data.classId));
      for (const div of divRows) {
        await db
          .insert(classSubjects)
          .values({
            classId: parsed.data.classId,
            divisionId: div.id,
            subjectId: created.id,
          })
          .onConflictDoNothing();
        if (parsed.data.teacherId) {
          await db
            .insert(teacherAssignments)
            .values({
              teacherId: parsed.data.teacherId,
              classId: parsed.data.classId,
              divisionId: div.id,
              subjectId: created.id,
            })
            .onConflictDoNothing();
        }
      }

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'CREATE',
        entityType: 'SUBJECT',
        entityId: created.id,
        newValue: created,
        summary: `Added subject ${created.code} — ${created.name}.`,
      });
      res.status(201).json({ subject: created });
    } catch (err) {
      console.error('Create subject error:', err);
      res.status(409).json({ error: 'A subject with that code already exists.' });
    }
  }
);

router.delete(
  '/subjects/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid subject ID.' });
      return;
    }
    try {
      await db.delete(subjects).where(eq(subjects.id, id));
      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'DELETE',
        entityType: 'SUBJECT',
        entityId: id,
        summary: `Deleted subject #${id}.`,
      });
      res.json({ ok: true });
    } catch {
      res.status(409).json({
        error: 'Cannot delete a subject that already has attendance sessions.',
      });
    }
  }
);

// --- STUDENTS CRUD ---
router.get('/students', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const classId = req.query.classId ? Number(req.query.classId) : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const rows = await db
      .select({
        id: students.id,
        fullName: students.fullName,
        prn: students.prn,
        rollNumber: students.rollNumber,
        email: students.email,
        mobile: students.mobile,
        classId: students.classId,
        divisionId: students.divisionId,
        academicYearId: students.academicYearId,
        semesterId: students.semesterId,
        admissionDate: students.admissionDate,
        status: students.status,
        classShortCode: classes.shortCode,
        className: classes.name,
        divisionName: divisions.name,
      })
      .from(students)
      .innerJoin(classes, eq(students.classId, classes.id))
      .innerJoin(divisions, eq(students.divisionId, divisions.id))
      .orderBy(classes.yearNumber, students.rollNumber);

    const recRows = await db.select().from(attendanceRecords);
    const statMap = new Map<number, { attended: number; total: number }>();
    for (const r of recRows) {
      const b = statMap.get(r.studentId) ?? { attended: 0, total: 0 };
      b.total += 1;
      if (r.status === 'PRESENT' || r.status === 'LATE') b.attended += 1;
      statMap.set(r.studentId, b);
    }

    let result = rows.map((st) => {
      const stat = statMap.get(st.id) ?? { attended: 0, total: 0 };
      const pct = computeAttendancePercentage(stat.attended, 0, stat.total);
      return {
        ...st,
        attendancePercentage: pct,
        attendedLectures: stat.attended,
        totalLectures: stat.total,
        health: getAttendanceHealth(pct),
      };
    });

    if (classId && Number.isInteger(classId)) {
      result = result.filter((r) => r.classId === classId);
    }
    if (search) {
      result = result.filter(
        (r) =>
          r.fullName.toLowerCase().includes(search) ||
          r.prn.toLowerCase().includes(search) ||
          r.rollNumber.toLowerCase().includes(search) ||
          r.email.toLowerCase().includes(search) ||
          r.classShortCode.toLowerCase().includes(search)
      );
    }

    // Students may only view their own record if hitting this endpoint
    if (req.authUser!.role === 'STUDENT') {
      result = result.filter((r) => r.id === req.authUser!.studentId);
    }

    res.json({ students: result });
  } catch (err) {
    console.error('List students error:', err);
    res.status(500).json({ error: 'Unable to load students.' });
  }
});

router.post(
  '/students',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      prn: z.string().trim().min(3).max(40),
      rollNumber: z.string().trim().min(1).max(20),
      email: z.string().trim().email().max(160),
      mobile: z.string().trim().max(20).optional(),
      classId: z.number().int().positive(),
      divisionId: z.number().int().positive(),
      academicYearId: z.number().int().positive(),
      semesterId: z.number().int().positive(),
      admissionDate: z.string().trim().max(20).optional(),
      password: z.string().min(8).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required student fields.' });
      return;
    }

    try {
      const email = parsed.data.email.toLowerCase();
      const passwordHash = parsed.data.password
        ? hashPassword(parsed.data.password)
        : null;

      const created = await db.transaction(async (tx) => {
        const existingUsers = await tx
          .select({ id: users.id, role: users.role })
          .from(users)
          .where(eq(users.email, email))
          .limit(1);

        if (existingUsers[0] && existingUsers[0].role !== 'STUDENT') {
          throw new Error('EMAIL_ROLE_CONFLICT');
        }

        const [userRow] = await tx
          .insert(users)
          .values({
            email,
            fullName: parsed.data.fullName,
            role: 'STUDENT',
            status: 'ACTIVE',
            mobile: parsed.data.mobile || null,
            passwordHash,
          })
          .onConflictDoUpdate({
            target: users.email,
            set: {
              fullName: parsed.data.fullName,
              ...(passwordHash ? { passwordHash } : {}),
            },
          })
          .returning();

        const [st] = await tx
          .insert(students)
          .values({
            userId: userRow.id,
            fullName: parsed.data.fullName,
            prn: parsed.data.prn.toUpperCase(),
            rollNumber: parsed.data.rollNumber,
            email,
            mobile: parsed.data.mobile || null,
            classId: parsed.data.classId,
            divisionId: parsed.data.divisionId,
            academicYearId: parsed.data.academicYearId,
            semesterId: parsed.data.semesterId,
            admissionDate: parsed.data.admissionDate || new Date().toISOString().slice(0, 10),
            status: 'ACTIVE',
          })
          .returning();

        return st;
      });

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'CREATE',
        entityType: 'STUDENT',
        entityId: created.id,
        newValue: created,
        summary: `Added student ${created.fullName} (${created.prn}).`,
      });
      res.status(201).json({ student: created });
    } catch (err) {
      if (err instanceof Error && err.message === 'EMAIL_ROLE_CONFLICT') {
        res.status(409).json({
          error: 'That email already belongs to an admin or faculty account.',
        });
        return;
      }
      console.error('Create student error:', err);
      res.status(409).json({
        error: 'A student with that PRN, email, or roll number already exists in this class.',
      });
    }
  }
);

router.patch(
  '/students/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      mobile: z.string().trim().max(20).optional().nullable(),
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      password: z.string().min(8).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid student update details.' });
      return;
    }
    try {
      const existingRows = await db
        .select()
        .from(students)
        .where(eq(students.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const [updated] = await db
        .update(students)
        .set({
          fullName: parsed.data.fullName ?? existing.fullName,
          mobile: parsed.data.mobile !== undefined ? parsed.data.mobile : existing.mobile,
          status: parsed.data.status ?? existing.status,
        })
        .where(eq(students.id, id))
        .returning();

      if (parsed.data.password && existing.userId) {
        await db
          .update(users)
          .set({ passwordHash: hashPassword(parsed.data.password), updatedAt: new Date() })
          .where(eq(users.id, existing.userId));
      } else if (parsed.data.password) {
        const [existingUser] = await db
          .select({ id: users.id, role: users.role })
          .from(users)
          .where(eq(users.email, existing.email))
          .limit(1);
        if (existingUser && existingUser.role !== 'STUDENT') {
          res.status(409).json({
            error: 'That email belongs to an admin or faculty account.',
          });
          return;
        }
        const [u] = existingUser
          ? await db
              .update(users)
              .set({ passwordHash: hashPassword(parsed.data.password), updatedAt: new Date() })
              .where(eq(users.id, existingUser.id))
              .returning()
          : await db
              .insert(users)
              .values({
                email: existing.email,
                fullName: existing.fullName,
                role: 'STUDENT',
                status: updated.status,
                passwordHash: hashPassword(parsed.data.password),
              })
              .returning();
        await db.update(students).set({ userId: u.id }).where(eq(students.id, id));
      }

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'UPDATE',
        entityType: 'STUDENT',
        entityId: id,
        previousValue: { status: existing.status, mobile: existing.mobile },
        newValue: { status: updated.status, mobile: updated.mobile },
        summary: `Updated student ${updated.fullName} (${updated.prn}).`,
      });

      res.json({ student: updated });
    } catch (err) {
      console.error('Update student error:', err);
      res.status(500).json({ error: 'Could not update student.' });
    }
  }
);

router.delete(
  '/students/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    try {
      await db.delete(students).where(eq(students.id, id));
      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'DELETE',
        entityType: 'STUDENT',
        entityId: id,
        summary: `Removed student #${id}.`,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete student error:', err);
      res.status(500).json({ error: 'Could not remove student.' });
    }
  }
);

// --- TEACHERS CRUD & ASSIGNMENTS ---
router.get(
  '/teachers',
  requireAuth,
  requireRole('ADMIN'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const teacherRows = await db
        .select({
          id: teachers.id,
          userId: teachers.userId,
          employeeCode: teachers.employeeCode,
          designation: teachers.designation,
          qualification: teachers.qualification,
          joiningDate: teachers.joiningDate,
          departmentId: teachers.departmentId,
          fullName: users.fullName,
          email: users.email,
          mobile: users.mobile,
          status: users.status,
        })
        .from(teachers)
        .innerJoin(users, eq(teachers.userId, users.id))
        .orderBy(teachers.employeeCode);

      const assignments = await db
        .select({
          id: teacherAssignments.id,
          teacherId: teacherAssignments.teacherId,
          classId: teacherAssignments.classId,
          divisionId: teacherAssignments.divisionId,
          subjectId: teacherAssignments.subjectId,
          classShortCode: classes.shortCode,
          subjectCode: subjects.code,
          subjectName: subjects.name,
        })
        .from(teacherAssignments)
        .innerJoin(classes, eq(teacherAssignments.classId, classes.id))
        .innerJoin(subjects, eq(teacherAssignments.subjectId, subjects.id));

      const sessionCounts = await db
        .select({
          teacherId: attendanceSessions.teacherId,
          count: sql<number>`count(*)::int`,
        })
        .from(attendanceSessions)
        .groupBy(attendanceSessions.teacherId);
      const countMap = new Map(sessionCounts.map((s) => [s.teacherId, Number(s.count)]));

      res.json({
        teachers: teacherRows.map((t) => ({
          ...t,
          assignments: assignments.filter((a) => a.teacherId === t.id),
          sessionsConducted: countMap.get(t.id) ?? 0,
        })),
      });
    } catch (err) {
      console.error('List teachers error:', err);
      res.status(500).json({ error: 'Unable to load teachers.' });
    }
  }
);

router.post(
  '/teachers',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(160),
      mobile: z.string().trim().max(20).optional(),
      employeeCode: z.string().trim().min(2).max(30),
      departmentId: z.number().int().positive(),
      designation: z.string().trim().min(2).max(80),
      qualification: z.string().trim().max(120).optional(),
      password: z.string().min(8).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required teacher fields.' });
      return;
    }

    try {
      const email = parsed.data.email.toLowerCase();
      const passwordHash = parsed.data.password
        ? hashPassword(parsed.data.password)
        : null;

      const created = await db.transaction(async (tx) => {
        const [u] = await tx
          .insert(users)
          .values({
            email,
            fullName: parsed.data.fullName,
            role: 'TEACHER',
            status: 'ACTIVE',
            mobile: parsed.data.mobile || null,
            passwordHash,
          })
          .returning();

        const [t] = await tx
          .insert(teachers)
          .values({
            userId: u.id,
            employeeCode: parsed.data.employeeCode.toUpperCase(),
            departmentId: parsed.data.departmentId,
            designation: parsed.data.designation,
            qualification: parsed.data.qualification || null,
            joiningDate: new Date().toISOString().slice(0, 10),
          })
          .returning();

        return { ...t, fullName: u.fullName, email: u.email, status: u.status };
      });

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'CREATE',
        entityType: 'TEACHER',
        entityId: created.id,
        newValue: { employeeCode: created.employeeCode, email: created.email },
        summary: `Added faculty member ${created.fullName} (${created.employeeCode}).`,
      });
      res.status(201).json({ teacher: created });
    } catch (err) {
      console.error('Create teacher error:', err);
      res.status(409).json({
        error: 'A teacher account with that email or employee code already exists.',
      });
    }
  }
);

router.patch(
  '/teachers/:id/password',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({ password: z.string().min(8).max(128) });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    try {
      const [t] = await db.select().from(teachers).where(eq(teachers.id, id)).limit(1);
      if (!t) {
        res.status(404).json({ error: 'Teacher not found.' });
        return;
      }
      await db
        .update(users)
        .set({ passwordHash: hashPassword(parsed.data.password), updatedAt: new Date() })
        .where(eq(users.id, t.userId));
      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'PASSWORD_SET',
        entityType: 'TEACHER',
        entityId: id,
        summary: `Updated login password for faculty #${id}.`,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Set teacher password error:', err);
      res.status(500).json({ error: 'Could not set password.' });
    }
  }
);

router.patch(
  '/teachers/:id/status',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ error: 'Invalid status update.' });
      return;
    }
    try {
      const [t] = await db.select().from(teachers).where(eq(teachers.id, id)).limit(1);
      if (!t) {
        res.status(404).json({ error: 'Teacher not found.' });
        return;
      }
      await db
        .update(users)
        .set({ status: parsed.data.status, updatedAt: new Date() })
        .where(eq(users.id, t.userId));
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to update teacher status.' });
    }
  }
);

// --- TIMETABLE WITH CONFLICT DETECTION ---
router.get('/timetable', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const classId = req.query.classId ? Number(req.query.classId) : undefined;
    const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;

    const rows = await db
      .select({
        id: timetablePeriods.id,
        classId: timetablePeriods.classId,
        divisionId: timetablePeriods.divisionId,
        subjectId: timetablePeriods.subjectId,
        teacherId: timetablePeriods.teacherId,
        substituteTeacherId: timetablePeriods.substituteTeacherId,
        dayOfWeek: timetablePeriods.dayOfWeek,
        periodNumber: timetablePeriods.periodNumber,
        startTime: timetablePeriods.startTime,
        endTime: timetablePeriods.endTime,
        room: timetablePeriods.room,
        sessionType: timetablePeriods.sessionType,
        batchName: timetablePeriods.batchName,
        classShortCode: classes.shortCode,
        divisionName: divisions.name,
        subjectCode: subjects.code,
        subjectName: subjects.name,
        teacherName: users.fullName,
      })
      .from(timetablePeriods)
      .innerJoin(classes, eq(timetablePeriods.classId, classes.id))
      .innerJoin(divisions, eq(timetablePeriods.divisionId, divisions.id))
      .innerJoin(subjects, eq(timetablePeriods.subjectId, subjects.id))
      .innerJoin(teachers, eq(timetablePeriods.teacherId, teachers.id))
      .innerJoin(users, eq(teachers.userId, users.id))
      .orderBy(timetablePeriods.periodNumber, timetablePeriods.startTime);

    let result = rows;
    if (classId && Number.isInteger(classId)) {
      result = result.filter((r) => r.classId === classId);
    }
    if (req.authUser!.role === 'TEACHER' && req.authUser!.teacherId) {
      result = result.filter(
        (r) =>
          r.teacherId === req.authUser!.teacherId ||
          r.substituteTeacherId === req.authUser!.teacherId
      );
    } else if (teacherId && Number.isInteger(teacherId) && req.authUser!.role === 'ADMIN') {
      result = result.filter((r) => r.teacherId === teacherId);
    }

    res.json({ periods: result });
  } catch (err) {
    console.error('Timetable fetch error:', err);
    res.status(500).json({ error: 'Unable to load timetable.' });
  }
});

router.post(
  '/timetable',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      classId: z.number().int().positive(),
      divisionId: z.number().int().positive(),
      subjectId: z.number().int().positive(),
      teacherId: z.number().int().positive(),
      dayOfWeek: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']),
      periodNumber: z.number().int().min(1).max(8),
      startTime: z.string().trim().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().trim().regex(/^\d{2}:\d{2}$/),
      room: z.string().trim().min(2).max(40),
      sessionType: z.enum(['THEORY', 'PRACTICAL']).default('THEORY'),
      batchName: z.string().trim().max(30).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid timetable period details.' });
      return;
    }

    const d = parsed.data;
    if (d.startTime >= d.endTime) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }

    try {
      const sameDay = await db
        .select()
        .from(timetablePeriods)
        .where(eq(timetablePeriods.dayOfWeek, d.dayOfWeek));

      const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
        aStart < bEnd && bStart < aEnd;

      const teacherConflict = sameDay.find(
        (p) =>
          p.teacherId === d.teacherId && overlaps(p.startTime, p.endTime, d.startTime, d.endTime)
      );
      if (teacherConflict) {
        res.status(409).json({
          error: `Teacher conflict: already assigned ${teacherConflict.startTime}–${teacherConflict.endTime} in ${teacherConflict.room}.`,
        });
        return;
      }

      const roomConflict = sameDay.find(
        (p) =>
          p.room.toLowerCase() === d.room.toLowerCase() &&
          overlaps(p.startTime, p.endTime, d.startTime, d.endTime)
      );
      if (roomConflict) {
        res.status(409).json({
          error: `Classroom conflict: ${d.room} is occupied ${roomConflict.startTime}–${roomConflict.endTime}.`,
        });
        return;
      }

      const [created] = await db
        .insert(timetablePeriods)
        .values({
          classId: d.classId,
          divisionId: d.divisionId,
          subjectId: d.subjectId,
          teacherId: d.teacherId,
          dayOfWeek: d.dayOfWeek,
          periodNumber: d.periodNumber,
          startTime: d.startTime,
          endTime: d.endTime,
          room: d.room,
          sessionType: d.sessionType,
          batchName: d.batchName || null,
        })
        .returning();

      await db
        .insert(teacherAssignments)
        .values({
          teacherId: d.teacherId,
          classId: d.classId,
          divisionId: d.divisionId,
          subjectId: d.subjectId,
        })
        .onConflictDoNothing();

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'CREATE',
        entityType: 'TIMETABLE',
        entityId: created.id,
        newValue: created,
        summary: `Scheduled ${d.dayOfWeek} ${d.startTime}–${d.endTime} in ${d.room}.`,
      });
      await createNotification({
        roleTarget: 'TEACHER',
        title: 'Timetable Updated',
        message: `New period scheduled on ${d.dayOfWeek} (${d.startTime}–${d.endTime}) in ${d.room}.`,
        category: 'TIMETABLE',
      });
      emitRealtimeEvent('timetable:updated', created);
      res.status(201).json({ period: created });
    } catch (err) {
      console.error('Create timetable error:', err);
      res.status(500).json({ error: 'Unable to save timetable period.' });
    }
  }
);

router.delete(
  '/timetable/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid timetable period ID.' });
      return;
    }
    try {
      await db.delete(timetablePeriods).where(eq(timetablePeriods.id, id));
      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'DELETE',
        entityType: 'TIMETABLE',
        entityId: id,
        summary: `Removed timetable slot #${id}.`,
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Could not remove timetable period.' });
    }
  }
);

// --- HOLIDAYS CRUD ---
router.get('/holidays', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(holidays).orderBy(holidays.holidayDate);
    res.json({ holidays: rows });
  } catch {
    res.status(500).json({ error: 'Unable to load holidays.' });
  }
});

router.post(
  '/holidays',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      title: z.string().trim().min(2).max(120),
      holidayDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
      type: z.enum(['Holiday', 'Exam', 'Event']).default('Holiday'),
      description: z.string().trim().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid holiday title and date.' });
      return;
    }
    try {
      const [created] = await db.insert(holidays).values(parsed.data).returning();
      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'CREATE',
        entityType: 'HOLIDAY',
        entityId: created.id,
        newValue: created,
        summary: `Added calendar entry: ${created.title} (${created.holidayDate}).`,
      });
      await createNotification({
        title: `Academic Calendar: ${created.title}`,
        message: `${created.type} scheduled on ${created.holidayDate}.`,
        category: 'SYSTEM',
      });
      res.status(201).json({ holiday: created });
    } catch {
      res.status(409).json({ error: 'A holiday or event already exists on that date.' });
    }
  }
);

router.delete(
  '/holidays/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid holiday ID.' });
      return;
    }
    try {
      await db.delete(holidays).where(and(eq(holidays.id, id), ne(holidays.id, -1)));
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Could not delete holiday.' });
    }
  }
);

// --- AUDIT LOGS ---
router.get(
  '/audit-logs',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const entityType =
        typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';
      const rows = entityType
        ? await db
            .select()
            .from(auditLogs)
            .where(eq(auditLogs.entityType, entityType))
            .orderBy(desc(auditLogs.createdAt))
            .limit(100)
        : await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
      res.json({ logs: rows });
    } catch {
      res.status(500).json({ error: 'Unable to load audit logs.' });
    }
  }
);

export default router;
