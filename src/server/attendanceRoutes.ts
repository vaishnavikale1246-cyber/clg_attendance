import { Router, type Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  academicYears,
  attendanceRecords,
  attendanceSessions,
  classes,
  divisions,
  holidays,
  leaveApplications,
  notifications,
  semesters,
  studentImports,
  students,
  subjects,
  teacherAssignments,
  teachers,
  timetablePeriods,
  users,
} from '../db/schema.ts';
import {
  classesNeededFor75,
  computeAttendancePercentage,
  getAttendanceHealth,
} from '../lib/attendanceMath.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { createNotification, emitRealtimeEvent, logAudit } from '../db/audit.ts';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
});

const ALLOWED_IMPORT_EXTS = new Set(['csv', 'xlsx', 'xls', 'pdf']);
const ALLOWED_LEAVE_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg']);

function getFileExt(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

async function resolveTeacherId(req: AuthRequest): Promise<number | null> {
  if (req.authUser!.role === 'TEACHER') {
    return req.authUser!.teacherId;
  }
  if (req.authUser!.role === 'ADMIN') {
    const qId = Number(req.query.teacherId || req.body?.teacherId);
    if (Number.isInteger(qId) && qId > 0) return qId;
    const first = await db.select({ id: teachers.id }).from(teachers).limit(1);
    return first[0]?.id ?? null;
  }
  return null;
}

async function resolveStudentId(req: AuthRequest): Promise<number | null> {
  if (req.authUser!.role === 'STUDENT') {
    return req.authUser!.studentId;
  }
  if (req.authUser!.role === 'ADMIN') {
    const qId = Number(req.query.studentId);
    if (Number.isInteger(qId) && qId > 0) return qId;
    const first = await db.select({ id: students.id }).from(students).limit(1);
    return first[0]?.id ?? null;
  }
  return null;
}

// --- TEACHER DASHBOARD ---
router.get(
  '/dashboard/teacher',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const teacherId = await resolveTeacherId(req);
      if (!teacherId) {
        res.status(404).json({ error: 'No faculty profile linked to this account.' });
        return;
      }

      const [teacherRow] = await db
        .select({
          id: teachers.id,
          employeeCode: teachers.employeeCode,
          designation: teachers.designation,
          fullName: users.fullName,
          email: users.email,
        })
        .from(teachers)
        .innerJoin(users, eq(teachers.userId, users.id))
        .where(eq(teachers.id, teacherId))
        .limit(1);

      const assignments = await db
        .select({
          id: teacherAssignments.id,
          classId: teacherAssignments.classId,
          divisionId: teacherAssignments.divisionId,
          subjectId: teacherAssignments.subjectId,
          classShortCode: classes.shortCode,
          className: classes.name,
          divisionName: divisions.name,
          subjectCode: subjects.code,
          subjectName: subjects.name,
          subjectType: subjects.type,
        })
        .from(teacherAssignments)
        .innerJoin(classes, eq(teacherAssignments.classId, classes.id))
        .innerJoin(divisions, eq(teacherAssignments.divisionId, divisions.id))
        .innerJoin(subjects, eq(teacherAssignments.subjectId, subjects.id))
        .where(eq(teacherAssignments.teacherId, teacherId));

      const uniqueClassIds = Array.from(new Set(assignments.map((a) => a.classId)));

      const [myTimetable, mySessions, allLeaves, allStudents] = await Promise.all([
        db
          .select({
            id: timetablePeriods.id,
            dayOfWeek: timetablePeriods.dayOfWeek,
            periodNumber: timetablePeriods.periodNumber,
            startTime: timetablePeriods.startTime,
            endTime: timetablePeriods.endTime,
            room: timetablePeriods.room,
            sessionType: timetablePeriods.sessionType,
            batchName: timetablePeriods.batchName,
            classId: timetablePeriods.classId,
            divisionId: timetablePeriods.divisionId,
            subjectId: timetablePeriods.subjectId,
            classShortCode: classes.shortCode,
            subjectCode: subjects.code,
            subjectName: subjects.name,
          })
          .from(timetablePeriods)
          .innerJoin(classes, eq(timetablePeriods.classId, classes.id))
          .innerJoin(subjects, eq(timetablePeriods.subjectId, subjects.id))
          .where(
            or(
              eq(timetablePeriods.teacherId, teacherId),
              eq(timetablePeriods.substituteTeacherId, teacherId)
            )
          )
          .orderBy(timetablePeriods.periodNumber),
        db
          .select({
            id: attendanceSessions.id,
            sessionDate: attendanceSessions.sessionDate,
            periodLabel: attendanceSessions.periodLabel,
            topicCovered: attendanceSessions.topicCovered,
            classId: attendanceSessions.classId,
            divisionId: attendanceSessions.divisionId,
            subjectId: attendanceSessions.subjectId,
            classShortCode: classes.shortCode,
            subjectCode: subjects.code,
            subjectName: subjects.name,
            createdAt: attendanceSessions.createdAt,
          })
          .from(attendanceSessions)
          .innerJoin(classes, eq(attendanceSessions.classId, classes.id))
          .innerJoin(subjects, eq(attendanceSessions.subjectId, subjects.id))
          .where(eq(attendanceSessions.teacherId, teacherId))
          .orderBy(desc(attendanceSessions.sessionDate), desc(attendanceSessions.createdAt))
          .limit(12),
        db
          .select({
            id: leaveApplications.id,
            studentId: leaveApplications.studentId,
            status: leaveApplications.status,
            classId: students.classId,
          })
          .from(leaveApplications)
          .innerJoin(students, eq(leaveApplications.studentId, students.id)),
        uniqueClassIds.length > 0
          ? db
              .select({ id: students.id, classId: students.classId })
              .from(students)
              .where(inArray(students.classId, uniqueClassIds))
          : Promise.resolve([]),
      ]);

      const pendingLeavesCount = allLeaves.filter(
        (l) => l.status === 'PENDING' && uniqueClassIds.includes(l.classId)
      ).length;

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
      const todaysLectures = myTimetable.filter((t) => t.dayOfWeek === effectiveDay);

      // Attach present/absent counts per session
      const sessionIds = mySessions.map((s) => s.id);
      const sessionRecords =
        sessionIds.length > 0
          ? await db
              .select()
              .from(attendanceRecords)
              .where(inArray(attendanceRecords.sessionId, sessionIds))
          : [];

      const enrichedSessions = mySessions.map((s) => {
        const recs = sessionRecords.filter((r) => r.sessionId === s.id);
        const present = recs.filter((r) => r.status === 'PRESENT').length;
        const late = recs.filter((r) => r.status === 'LATE').length;
        const absent = recs.filter((r) => r.status === 'ABSENT').length;
        return {
          ...s,
          present,
          late,
          absent,
          total: recs.length,
          percentage: computeAttendancePercentage(present, late, recs.length),
        };
      });

      res.json({
        teacher: teacherRow,
        kpis: {
          assignedClasses: uniqueClassIds.length,
          assignedSubjects: assignments.length,
          todaysLectures: todaysLectures.length,
          sessionsConducted: mySessions.length,
          pendingLeaves: pendingLeavesCount,
          totalStudents: allStudents.length,
        },
        assignments,
        todayDay: effectiveDay,
        todaysLectures,
        timetable: myTimetable,
        recentSessions: enrichedSessions,
      });
    } catch (err) {
      console.error('Teacher dashboard error:', err);
      res.status(500).json({ error: 'Unable to load teacher dashboard.' });
    }
  }
);

// --- STUDENT DASHBOARD (READ-ONLY ATTENDANCE ACCESS) ---
router.get(
  '/dashboard/student',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const studentId = await resolveStudentId(req);
      if (!studentId) {
        res.status(404).json({
          error:
            'No student profile is linked to this account yet. Ask the HOD to map your college email.',
        });
        return;
      }

      const [studentRow] = await db
        .select({
          id: students.id,
          fullName: students.fullName,
          prn: students.prn,
          rollNumber: students.rollNumber,
          email: students.email,
          mobile: students.mobile,
          admissionDate: students.admissionDate,
          classId: students.classId,
          divisionId: students.divisionId,
          classShortCode: classes.shortCode,
          className: classes.name,
          divisionName: divisions.name,
          academicYear: academicYears.label,
          semesterLabel: semesters.label,
        })
        .from(students)
        .innerJoin(classes, eq(students.classId, classes.id))
        .innerJoin(divisions, eq(students.divisionId, divisions.id))
        .innerJoin(academicYears, eq(students.academicYearId, academicYears.id))
        .innerJoin(semesters, eq(students.semesterId, semesters.id))
        .where(eq(students.id, studentId))
        .limit(1);

      if (!studentRow) {
        res.status(404).json({ error: 'Student record not found.' });
        return;
      }

      const [myRecords, classSubjectsList, allHolidays, myLeaves] = await Promise.all([
        db
          .select({
            id: attendanceRecords.id,
            status: attendanceRecords.status,
            remarks: attendanceRecords.remarks,
            sessionId: attendanceSessions.id,
            sessionDate: attendanceSessions.sessionDate,
            periodLabel: attendanceSessions.periodLabel,
            sessionType: attendanceSessions.sessionType,
            topicCovered: attendanceSessions.topicCovered,
            subjectId: subjects.id,
            subjectCode: subjects.code,
            subjectName: subjects.name,
          })
          .from(attendanceRecords)
          .innerJoin(attendanceSessions, eq(attendanceRecords.sessionId, attendanceSessions.id))
          .innerJoin(subjects, eq(attendanceSessions.subjectId, subjects.id))
          .where(eq(attendanceRecords.studentId, studentId))
          .orderBy(desc(attendanceSessions.sessionDate), attendanceSessions.periodLabel),
        db
          .select()
          .from(subjects)
          .where(eq(subjects.classId, studentRow.classId))
          .orderBy(subjects.code),
        db.select().from(holidays).orderBy(holidays.holidayDate),
        db
          .select()
          .from(leaveApplications)
          .where(eq(leaveApplications.studentId, studentId))
          .orderBy(desc(leaveApplications.createdAt)),
      ]);

      const total = myRecords.length;
      const present = myRecords.filter((r) => r.status === 'PRESENT').length;
      const late = myRecords.filter((r) => r.status === 'LATE').length;
      const absent = myRecords.filter((r) => r.status === 'ABSENT').length;
      const overallPercentage = computeAttendancePercentage(present, late, total);
      const health = getAttendanceHealth(overallPercentage);
      const neededFor75 = classesNeededFor75(present + late, total);

      const subjectWise = classSubjectsList.map((sub) => {
        const subRecs = myRecords.filter((r) => r.subjectId === sub.id);
        const p = subRecs.filter((r) => r.status === 'PRESENT').length;
        const l = subRecs.filter((r) => r.status === 'LATE').length;
        const a = subRecs.filter((r) => r.status === 'ABSENT').length;
        const pct = computeAttendancePercentage(p, l, subRecs.length);
        return {
          subjectId: sub.id,
          code: sub.code,
          name: sub.name,
          type: sub.type,
          present: p,
          late: l,
          absent: a,
          total: subRecs.length,
          percentage: pct,
          health: getAttendanceHealth(pct),
          classesNeeded: classesNeededFor75(p + l, subRecs.length),
        };
      });

      // Monthly summary chart
      const monthMap = new Map<string, { present: number; late: number; absent: number; total: number }>();
      for (const r of myRecords) {
        const month = r.sessionDate.slice(0, 7);
        const b = monthMap.get(month) ?? { present: 0, late: 0, absent: 0, total: 0 };
        b.total += 1;
        if (r.status === 'PRESENT') b.present += 1;
        else if (r.status === 'LATE') b.late += 1;
        else b.absent += 1;
        monthMap.set(month, b);
      }

      const monthly = Array.from(monthMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, b]) => ({
          month,
          percentage: computeAttendancePercentage(b.present, b.late, b.total),
          present: b.present,
          late: b.late,
          absent: b.absent,
          total: b.total,
        }));

      res.json({
        student: studentRow,
        summary: {
          percentage: overallPercentage,
          total,
          present,
          late,
          absent,
          health,
          classesNeededFor75: neededFor75,
        },
        subjectWise,
        monthly,
        records: myRecords,
        holidays: allHolidays,
        leaves: myLeaves,
      });
    } catch (err) {
      console.error('Student dashboard error:', err);
      res.status(500).json({ error: 'Unable to load student attendance overview.' });
    }
  }
);

// --- ATTENDANCE ROSTER & MARKING ---
router.get(
  '/attendance/roster',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const classId = Number(req.query.classId);
    const divisionId = Number(req.query.divisionId);
    const subjectId = Number(req.query.subjectId);
    const sessionDate = typeof req.query.sessionDate === 'string' ? req.query.sessionDate.trim() : '';
    const periodLabel = typeof req.query.periodLabel === 'string' ? req.query.periodLabel.trim() : '';

    if (!Number.isInteger(classId) || !Number.isInteger(divisionId) || !Number.isInteger(subjectId)) {
      res.status(400).json({ error: 'Select class, division, and subject.' });
      return;
    }

    try {
      // Check teacher assignment strictly on backend
      if (req.authUser!.role === 'TEACHER') {
        if (!req.authUser!.teacherId) {
          res.status(403).json({ error: 'No faculty assignment linked to this account.' });
          return;
        }
        const assigned = await db
          .select()
          .from(teacherAssignments)
          .where(
            and(
              eq(teacherAssignments.teacherId, req.authUser!.teacherId),
              eq(teacherAssignments.classId, classId),
              eq(teacherAssignments.divisionId, divisionId),
              eq(teacherAssignments.subjectId, subjectId)
            )
          )
          .limit(1);
        if (!assigned[0]) {
          res.status(403).json({
            error: 'You are not assigned to mark attendance for this class and subject.',
          });
          return;
        }
      }

      const [holidayRow, roster, existingSession] = await Promise.all([
        sessionDate
          ? db
              .select()
              .from(holidays)
              .where(eq(holidays.holidayDate, sessionDate))
              .limit(1)
          : Promise.resolve([]),
        db
          .select({
            id: students.id,
            fullName: students.fullName,
            prn: students.prn,
            rollNumber: students.rollNumber,
            email: students.email,
          })
          .from(students)
          .where(
            and(
              eq(students.classId, classId),
              eq(students.divisionId, divisionId),
              eq(students.status, 'ACTIVE')
            )
          )
          .orderBy(students.rollNumber),
        sessionDate && periodLabel
          ? db
              .select()
              .from(attendanceSessions)
              .where(
                and(
                  eq(attendanceSessions.classId, classId),
                  eq(attendanceSessions.divisionId, divisionId),
                  eq(attendanceSessions.subjectId, subjectId),
                  eq(attendanceSessions.sessionDate, sessionDate),
                  eq(attendanceSessions.periodLabel, periodLabel)
                )
              )
              .limit(1)
          : Promise.resolve([]),
      ]);

      let existingRecords: Array<{ studentId: number; status: 'PRESENT' | 'ABSENT' | 'LATE'; remarks: string | null }> = [];
      if (existingSession[0]) {
        existingRecords = await db
          .select({
            studentId: attendanceRecords.studentId,
            status: attendanceRecords.status,
            remarks: attendanceRecords.remarks,
          })
          .from(attendanceRecords)
          .where(eq(attendanceRecords.sessionId, existingSession[0].id));
      }

      const recMap = new Map(existingRecords.map((r) => [r.studentId, r]));

      res.json({
        holiday: holidayRow[0] ?? null,
        existingSession: existingSession[0] ?? null,
        students: roster.map((st) => ({
          ...st,
          status: recMap.get(st.id)?.status ?? 'PRESENT',
          remarks: recMap.get(st.id)?.remarks ?? '',
        })),
      });
    } catch (err) {
      console.error('Roster fetch error:', err);
      res.status(500).json({ error: 'Unable to load student roster.' });
    }
  }
);

router.post(
  '/attendance/sessions',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      classId: z.number().int().positive(),
      divisionId: z.number().int().positive(),
      subjectId: z.number().int().positive(),
      sessionDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
      periodLabel: z.string().trim().min(2).max(40),
      sessionType: z.enum(['THEORY', 'PRACTICAL']).default('THEORY'),
      topicCovered: z.string().trim().max(240).optional(),
      records: z
        .array(
          z.object({
            studentId: z.number().int().positive(),
            status: z.enum(['PRESENT', 'ABSENT', 'LATE']),
            remarks: z.string().trim().max(200).optional(),
          })
        )
        .min(1),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all attendance fields.' });
      return;
    }

    const d = parsed.data;
    try {
      // Block holiday attendance unless explicitly noted
      const [holiday] = await db
        .select()
        .from(holidays)
        .where(eq(holidays.holidayDate, d.sessionDate))
        .limit(1);
      if (holiday && holiday.type === 'Holiday') {
        res.status(400).json({
          error: `Cannot mark attendance on holiday: ${holiday.title} (${d.sessionDate}).`,
        });
        return;
      }

      let teacherId = req.authUser!.teacherId;
      if (req.authUser!.role === 'TEACHER') {
        if (!teacherId) {
          res.status(403).json({ error: 'No teacher profile linked.' });
          return;
        }
        const assigned = await db
          .select()
          .from(teacherAssignments)
          .where(
            and(
              eq(teacherAssignments.teacherId, teacherId),
              eq(teacherAssignments.classId, d.classId),
              eq(teacherAssignments.divisionId, d.divisionId),
              eq(teacherAssignments.subjectId, d.subjectId)
            )
          )
          .limit(1);
        if (!assigned[0]) {
          res.status(403).json({
            error: 'Not authorized to mark attendance for this class or subject.',
          });
          return;
        }
      } else {
        const anyTeacher = await db
          .select()
          .from(teacherAssignments)
          .where(
            and(
              eq(teacherAssignments.classId, d.classId),
              eq(teacherAssignments.subjectId, d.subjectId)
            )
          )
          .limit(1);
        teacherId = anyTeacher[0]?.teacherId ?? null;
        if (!teacherId) {
          const fallback = await db.select({ id: teachers.id }).from(teachers).limit(1);
          teacherId = fallback[0]?.id ?? null;
        }
      }

      if (!teacherId) {
        res.status(400).json({ error: 'No teacher record available for this session.' });
        return;
      }

      const duplicate = await db
        .select({ id: attendanceSessions.id })
        .from(attendanceSessions)
        .where(
          and(
            eq(attendanceSessions.classId, d.classId),
            eq(attendanceSessions.divisionId, d.divisionId),
            eq(attendanceSessions.subjectId, d.subjectId),
            eq(attendanceSessions.sessionDate, d.sessionDate),
            eq(attendanceSessions.periodLabel, d.periodLabel)
          )
        )
        .limit(1);

      if (duplicate[0]) {
        res.status(409).json({
          error:
            'Attendance for this class, subject, date, and period is already recorded. Use Edit Attendance instead.',
          existingSessionId: duplicate[0].id,
        });
        return;
      }

      const saved = await db.transaction(async (tx) => {
        const [session] = await tx
          .insert(attendanceSessions)
          .values({
            classId: d.classId,
            divisionId: d.divisionId,
            subjectId: d.subjectId,
            teacherId: teacherId!,
            sessionDate: d.sessionDate,
            periodLabel: d.periodLabel,
            sessionType: d.sessionType,
            topicCovered: d.topicCovered || null,
          })
          .returning();

        await tx.insert(attendanceRecords).values(
          d.records.map((r) => ({
            sessionId: session.id,
            studentId: r.studentId,
            status: r.status,
            remarks: r.remarks || null,
          }))
        );

        return session;
      });

      const present = d.records.filter((r) => r.status === 'PRESENT').length;
      const late = d.records.filter((r) => r.status === 'LATE').length;
      const absent = d.records.filter((r) => r.status === 'ABSENT').length;
      const pct = computeAttendancePercentage(present, late, d.records.length);

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'ATTENDANCE_MARKED',
        entityType: 'ATTENDANCE_SESSION',
        entityId: saved.id,
        newValue: { present, late, absent, percentage: pct, date: d.sessionDate },
        summary: `Marked attendance for ${d.sessionDate} (${d.periodLabel}): ${present} present, ${late} late, ${absent} absent (${pct}%).`,
      });

      await createNotification({
        roleTarget: 'ADMIN',
        title: `Attendance Saved (${pct}%)`,
        message: `${req.authUser!.fullName} submitted ${d.periodLabel} on ${d.sessionDate} (${present}P / ${late}L / ${absent}A).`,
        category: 'ATTENDANCE',
      });

      emitRealtimeEvent('attendance:updated', { sessionId: saved.id, percentage: pct });
      res.status(201).json({ session: saved, stats: { present, late, absent, percentage: pct } });
    } catch (err) {
      console.error('Save attendance error:', err);
      res.status(500).json({ error: 'Unable to save attendance right now.' });
    }
  }
);

router.put(
  '/attendance/sessions/:id',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({
      topicCovered: z.string().trim().max(240).optional(),
      records: z
        .array(
          z.object({
            studentId: z.number().int().positive(),
            status: z.enum(['PRESENT', 'ABSENT', 'LATE']),
            remarks: z.string().trim().max(200).optional(),
          })
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ error: 'Invalid attendance edit payload.' });
      return;
    }

    try {
      const [existing] = await db
        .select()
        .from(attendanceSessions)
        .where(eq(attendanceSessions.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }

      // Enforce edit window and ownership for teachers
      if (req.authUser!.role === 'TEACHER') {
        if (existing.teacherId !== req.authUser!.teacherId) {
          res.status(403).json({ error: 'Only the assigned teacher or HOD can modify this session.' });
          return;
        }
        const elapsedHours =
          (Date.now() - new Date(existing.createdAt).getTime()) / (1000 * 60 * 60);
        if (elapsedHours > existing.editWindowHours) {
          res.status(403).json({
            error: `The ${existing.editWindowHours}-hour editing window has closed. Contact the Admin/HOD for approval.`,
          });
          return;
        }
      }

      const prevRecords = await db
        .select({
          studentId: attendanceRecords.studentId,
          status: attendanceRecords.status,
        })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.sessionId, id));

      await db.transaction(async (tx) => {
        await tx
          .update(attendanceSessions)
          .set({
            topicCovered: parsed.data.topicCovered ?? existing.topicCovered,
            updatedAt: new Date(),
          })
          .where(eq(attendanceSessions.id, id));

        for (const r of parsed.data.records) {
          await tx
            .insert(attendanceRecords)
            .values({
              sessionId: id,
              studentId: r.studentId,
              status: r.status,
              remarks: r.remarks || null,
            })
            .onConflictDoUpdate({
              target: [attendanceRecords.sessionId, attendanceRecords.studentId],
              set: {
                status: r.status,
                remarks: r.remarks || null,
                updatedAt: new Date(),
              },
            });
        }
      });

      const changedCount = parsed.data.records.filter((r) => {
        const old = prevRecords.find((p) => p.studentId === r.studentId);
        return old && old.status !== r.status;
      }).length;

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'ATTENDANCE_EDITED',
        entityType: 'ATTENDANCE_SESSION',
        entityId: id,
        previousValue: prevRecords,
        newValue: parsed.data.records,
        summary: `Updated attendance session #${id} (${existing.sessionDate}, ${existing.periodLabel}): ${changedCount} student status changes.`,
      });

      emitRealtimeEvent('attendance:updated', { sessionId: id });
      res.json({ ok: true, changedCount });
    } catch (err) {
      console.error('Edit attendance error:', err);
      res.status(500).json({ error: 'Unable to update attendance.' });
    }
  }
);

router.get(
  '/attendance/sessions',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select({
          id: attendanceSessions.id,
          sessionDate: attendanceSessions.sessionDate,
          periodLabel: attendanceSessions.periodLabel,
          sessionType: attendanceSessions.sessionType,
          topicCovered: attendanceSessions.topicCovered,
          classId: attendanceSessions.classId,
          divisionId: attendanceSessions.divisionId,
          subjectId: attendanceSessions.subjectId,
          teacherId: attendanceSessions.teacherId,
          classShortCode: classes.shortCode,
          subjectCode: subjects.code,
          subjectName: subjects.name,
          teacherName: users.fullName,
          createdAt: attendanceSessions.createdAt,
        })
        .from(attendanceSessions)
        .innerJoin(classes, eq(attendanceSessions.classId, classes.id))
        .innerJoin(subjects, eq(attendanceSessions.subjectId, subjects.id))
        .innerJoin(teachers, eq(attendanceSessions.teacherId, teachers.id))
        .innerJoin(users, eq(teachers.userId, users.id))
        .orderBy(desc(attendanceSessions.sessionDate), desc(attendanceSessions.createdAt))
        .limit(60);

      const filtered =
        req.authUser!.role === 'TEACHER' && req.authUser!.teacherId
          ? rows.filter((r) => r.teacherId === req.authUser!.teacherId)
          : rows;

      const ids = filtered.map((r) => r.id);
      const recs =
        ids.length > 0
          ? await db
              .select()
              .from(attendanceRecords)
              .where(inArray(attendanceRecords.sessionId, ids))
          : [];

      res.json({
        sessions: filtered.map((s) => {
          const sRecs = recs.filter((r) => r.sessionId === s.id);
          const present = sRecs.filter((r) => r.status === 'PRESENT').length;
          const late = sRecs.filter((r) => r.status === 'LATE').length;
          const absent = sRecs.filter((r) => r.status === 'ABSENT').length;
          return {
            ...s,
            present,
            late,
            absent,
            total: sRecs.length,
            percentage: computeAttendancePercentage(present, late, sRecs.length),
          };
        }),
      });
    } catch (err) {
      console.error('List sessions error:', err);
      res.status(500).json({ error: 'Unable to load attendance history.' });
    }
  }
);

// --- STUDENT LIST IMPORT (CSV, XLSX, XLS, PDF) ---
router.post(
  '/imports/parse',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  upload.single('file'),
  async (req: AuthRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a CSV, Excel, or PDF file to upload.' });
      return;
    }

    const ext = getFileExt(file.originalname);
    if (!ALLOWED_IMPORT_EXTS.has(ext)) {
      res.status(400).json({
        error: 'Unsupported file format. Upload .csv, .xlsx, .xls, or .pdf (max 10 MB).',
      });
      return;
    }

    try {
      let headers: string[] = [];
      let rows: Array<Record<string, string>> = [];

      if (ext === 'pdf') {
        // Lightweight text extraction for text-based PDFs (lines with commas/tabs/spaces)
        const text = file.buffer.toString('latin1');
        const printable = text.match(/[A-Za-z0-9@._\-,\t ]{8,}/g) ?? [];
        const candidates = printable
          .map((line) => line.trim())
          .filter((line) => line.includes(',') || line.includes('@'));
        if (candidates.length < 2) {
          res.status(422).json({
            error:
              'This PDF appears to be scanned or non-tabular. Please upload a CSV or Excel (.xlsx/.xls) student list for accurate column mapping.',
          });
          return;
        }
        headers = candidates[0].split(',').map((h) => h.trim());
        rows = candidates.slice(1, 200).map((line) => {
          const vals = line.split(',');
          const obj: Record<string, string> = {};
          headers.forEach((h, i) => {
            obj[h] = (vals[i] ?? '').trim();
          });
          return obj;
        });
      } else {
        const workbook = XLSX.read(file.buffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) {
          res.status(400).json({ error: 'The uploaded spreadsheet has no sheets.' });
          return;
        }
        const sheet = workbook.Sheets[sheetName];
        const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
          defval: '',
          raw: false,
        });
        if (jsonRows.length === 0) {
          res.status(400).json({ error: 'No student rows found in this file.' });
          return;
        }
        const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype']);
        headers = Object.keys(jsonRows[0]).filter(
          (h) => h && !unsafeKeys.has(h.trim().toLowerCase())
        );
        rows = jsonRows.slice(0, 500).map((r) => {
          const obj: Record<string, string> = {};
          for (const h of headers) {
            obj[h] = String(r[h] ?? '').trim();
          }
          return obj;
        });
      }

      // Auto-detect smart column mapping
      const pick = (patterns: RegExp[]) =>
        headers.find((h) => patterns.some((re) => re.test(h.toLowerCase()))) ?? '';

      const suggestedMapping = {
        fullName: pick([/full\s*name/, /student\s*name/, /^name$/]),
        prn: pick([/prn/, /enroll/, /reg/]),
        rollNumber: pick([/roll/, /^r\.?\s*no/, /seat/]),
        email: pick([/email/, /mail/]),
        mobile: pick([/mobile/, /phone/, /contact/]),
      };

      const existingPrns = await db.select({ prn: students.prn }).from(students);
      const existingEmails = await db.select({ email: students.email }).from(students);

      res.json({
        fileName: file.originalname,
        fileType: ext.toUpperCase(),
        headers,
        suggestedMapping,
        totalRows: rows.length,
        rows,
        existingPrns: existingPrns.map((p) => p.prn.toUpperCase()),
        existingEmails: existingEmails.map((e) => e.email.toLowerCase()),
      });
    } catch (err) {
      console.error('Import parse error:', err);
      res.status(400).json({
        error: 'Could not read the uploaded file. Check that it is a valid spreadsheet or CSV.',
      });
    }
  }
);

router.post(
  '/imports/commit',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      fileName: z.string().trim().min(1).max(200),
      fileType: z.string().trim().min(1).max(16),
      classId: z.number().int().positive(),
      divisionId: z.number().int().positive(),
      rows: z
        .array(
          z.object({
            fullName: z.string().trim().min(2).max(120),
            prn: z.string().trim().min(2).max(40),
            rollNumber: z.string().trim().min(1).max(20),
            email: z.string().trim().email().max(160),
            mobile: z.string().trim().max(20).optional(),
          })
        )
        .min(1)
        .max(500),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Some student rows have missing or invalid fields. Fix them in the preview before importing.',
      });
      return;
    }

    try {
      const [ay] = await db
        .select()
        .from(academicYears)
        .where(eq(academicYears.isCurrent, true))
        .limit(1);
      const [cls] = await db
        .select()
        .from(classes)
        .where(eq(classes.id, parsed.data.classId))
        .limit(1);
      const semNum = cls?.yearNumber === 1 ? 1 : cls?.yearNumber === 2 ? 3 : 5;
      const [sem] = await db
        .select()
        .from(semesters)
        .where(eq(semesters.number, semNum))
        .limit(1);

      if (!ay || !sem) {
        res.status(400).json({ error: 'Active academic year or semester is missing.' });
        return;
      }

      let importedCount = 0;
      let skippedCount = 0;

      await db.transaction(async (tx) => {
        for (const r of parsed.data.rows) {
          const prn = r.prn.toUpperCase();
          const email = r.email.toLowerCase();

          const exists = await tx
            .select({ id: students.id })
            .from(students)
            .where(or(eq(students.prn, prn), eq(students.email, email)))
            .limit(1);

          if (exists[0]) {
            skippedCount += 1;
            continue;
          }

          await tx.insert(students).values({
            fullName: r.fullName,
            prn,
            rollNumber: r.rollNumber,
            email,
            mobile: r.mobile || null,
            classId: parsed.data.classId,
            divisionId: parsed.data.divisionId,
            academicYearId: ay.id,
            semesterId: sem.id,
            admissionDate: new Date().toISOString().slice(0, 10),
            status: 'ACTIVE',
          });
          importedCount += 1;
        }

        await tx.insert(studentImports).values({
          uploadedByUserId: req.authUser!.id,
          fileName: parsed.data.fileName,
          fileType: parsed.data.fileType,
          classId: parsed.data.classId,
          divisionId: parsed.data.divisionId,
          totalRows: parsed.data.rows.length,
          importedCount,
          skippedCount,
        });
      });

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: 'STUDENT_IMPORT',
        entityType: 'STUDENT_IMPORT',
        newValue: { fileName: parsed.data.fileName, importedCount, skippedCount },
        summary: `Imported ${importedCount} students from ${parsed.data.fileName} (${skippedCount} duplicates skipped).`,
      });

      await createNotification({
        roleTarget: 'ADMIN',
        title: 'Student List Imported',
        message: `${req.authUser!.fullName} imported ${importedCount} students from ${parsed.data.fileName}.`,
        category: 'IMPORT',
      });

      emitRealtimeEvent('students:imported', { importedCount, skippedCount });
      res.status(201).json({ importedCount, skippedCount });
    } catch (err) {
      console.error('Commit import error:', err);
      res.status(500).json({ error: 'Unable to complete student import.' });
    }
  }
);

router.get(
  '/imports/history',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select({
          id: studentImports.id,
          fileName: studentImports.fileName,
          fileType: studentImports.fileType,
          totalRows: studentImports.totalRows,
          importedCount: studentImports.importedCount,
          skippedCount: studentImports.skippedCount,
          createdAt: studentImports.createdAt,
          classShortCode: classes.shortCode,
          uploadedByName: users.fullName,
        })
        .from(studentImports)
        .innerJoin(classes, eq(studentImports.classId, classes.id))
        .leftJoin(users, eq(studentImports.uploadedByUserId, users.id))
        .orderBy(desc(studentImports.createdAt))
        .limit(30);
      res.json({ imports: rows });
    } catch {
      res.status(500).json({ error: 'Unable to load import history.' });
    }
  }
);

// --- LEAVE APPLICATIONS ---
router.get('/leaves', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: leaveApplications.id,
        studentId: leaveApplications.studentId,
        startDate: leaveApplications.startDate,
        endDate: leaveApplications.endDate,
        reason: leaveApplications.reason,
        description: leaveApplications.description,
        attachmentName: leaveApplications.attachmentName,
        status: leaveApplications.status,
        teacherRemarks: leaveApplications.teacherRemarks,
        createdAt: leaveApplications.createdAt,
        studentName: students.fullName,
        prn: students.prn,
        rollNumber: students.rollNumber,
        classId: students.classId,
        classShortCode: classes.shortCode,
      })
      .from(leaveApplications)
      .innerJoin(students, eq(leaveApplications.studentId, students.id))
      .innerJoin(classes, eq(students.classId, classes.id))
      .orderBy(desc(leaveApplications.createdAt));

    let result = rows;
    if (req.authUser!.role === 'STUDENT') {
      result = rows.filter((r) => r.studentId === req.authUser!.studentId);
    } else if (req.authUser!.role === 'TEACHER' && req.authUser!.teacherId) {
      const assigned = await db
        .select({ classId: teacherAssignments.classId })
        .from(teacherAssignments)
        .where(eq(teacherAssignments.teacherId, req.authUser!.teacherId));
      const allowedClasses = new Set(assigned.map((a) => a.classId));
      result = rows.filter((r) => allowedClasses.has(r.classId));
    }

    res.json({ leaves: result });
  } catch (err) {
    console.error('List leaves error:', err);
    res.status(500).json({ error: 'Unable to load leave applications.' });
  }
});

router.post(
  '/leaves',
  requireAuth,
  requireRole('STUDENT'),
  upload.single('attachment'),
  async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().trim().min(2).max(80),
      description: z.string().trim().min(5).max(800),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all leave application fields.' });
      return;
    }

    if (parsed.data.endDate < parsed.data.startDate) {
      res.status(400).json({ error: 'End date cannot be before start date.' });
      return;
    }

    if (!req.authUser!.studentId) {
      res.status(400).json({ error: 'No student profile linked to your account.' });
      return;
    }

    const file = req.file;
    if (file && !ALLOWED_LEAVE_EXTS.has(getFileExt(file.originalname))) {
      res.status(400).json({
        error: 'Supporting documents must be PDF, PNG, or JPG (max 10 MB).',
      });
      return;
    }

    try {
      const [created] = await db
        .insert(leaveApplications)
        .values({
          studentId: req.authUser!.studentId,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
          reason: parsed.data.reason,
          description: parsed.data.description,
          attachmentName: file?.originalname ?? null,
          attachmentMime: file?.mimetype ?? null,
          status: 'PENDING',
        })
        .returning();

      await createNotification({
        roleTarget: 'TEACHER',
        title: 'New Leave Application',
        message: `${req.authUser!.fullName} applied for leave (${parsed.data.startDate} to ${parsed.data.endDate}).`,
        category: 'LEAVE',
      });
      await createNotification({
        roleTarget: 'ADMIN',
        title: 'New Leave Application',
        message: `${req.authUser!.fullName} submitted a ${parsed.data.reason} request.`,
        category: 'LEAVE',
      });
      emitRealtimeEvent('leave:created', created);

      res.status(201).json({ leave: created });
    } catch (err) {
      console.error('Create leave error:', err);
      res.status(500).json({ error: 'Unable to submit leave application.' });
    }
  }
);

router.patch(
  '/leaves/:id/review',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['APPROVED', 'REJECTED']),
      teacherRemarks: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ error: 'Provide a valid decision.' });
      return;
    }

    try {
      const [existing] = await db
        .select()
        .from(leaveApplications)
        .where(eq(leaveApplications.id, id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Leave application not found.' });
        return;
      }

      // Ensure teachers can only review leave requests for their assigned classes
      if (req.authUser!.role === 'TEACHER') {
        if (!req.authUser!.teacherId) {
          res.status(403).json({ error: 'No faculty profile linked to this account.' });
          return;
        }
        const [st] = await db
          .select({ classId: students.classId })
          .from(students)
          .where(eq(students.id, existing.studentId))
          .limit(1);
        const assigned = st
          ? await db
              .select({ id: teacherAssignments.id })
              .from(teacherAssignments)
              .where(
                and(
                  eq(teacherAssignments.teacherId, req.authUser!.teacherId),
                  eq(teacherAssignments.classId, st.classId)
                )
              )
              .limit(1)
          : [];
        if (!assigned[0]) {
          res.status(403).json({
            error: 'You can only review leave requests for your assigned classes.',
          });
          return;
        }
      }

      const [updated] = await db
        .update(leaveApplications)
        .set({
          status: parsed.data.status,
          teacherRemarks: parsed.data.teacherRemarks || null,
          reviewedByTeacherId:
            req.authUser!.role === 'TEACHER' ? req.authUser!.teacherId : null,
          reviewedByAdminUserId:
            req.authUser!.role === 'ADMIN' ? req.authUser!.id : null,
          updatedAt: new Date(),
        })
        .where(eq(leaveApplications.id, id))
        .returning();

      const [studentRow] = await db
        .select({ userId: students.userId, fullName: students.fullName })
        .from(students)
        .where(eq(students.id, existing.studentId))
        .limit(1);

      if (studentRow?.userId) {
        await createNotification({
          userId: studentRow.userId,
          title: `Leave ${parsed.data.status === 'APPROVED' ? 'Approved' : 'Rejected'}`,
          message: `Your leave (${existing.startDate} to ${existing.endDate}) was ${parsed.data.status.toLowerCase()}.`,
          category: 'LEAVE',
        });
      }

      await logAudit({
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        actionType: `LEAVE_${parsed.data.status}`,
        entityType: 'LEAVE_APPLICATION',
        entityId: id,
        previousValue: { status: existing.status },
        newValue: { status: updated.status, remarks: updated.teacherRemarks },
        summary: `${parsed.data.status} leave application #${id} for ${studentRow?.fullName ?? 'student'}.`,
      });

      emitRealtimeEvent('leave:updated', updated);
      res.json({ leave: updated });
    } catch (err) {
      console.error('Leave review error:', err);
      res.status(500).json({ error: 'Unable to update leave status.' });
    }
  }
);

// --- REPORTS ---
router.get(
  '/reports/attendance',
  requireAuth,
  requireRole('ADMIN', 'TEACHER'),
  async (req: AuthRequest, res: Response) => {
    try {
      const reportType = typeof req.query.type === 'string' ? req.query.type : 'student';
      const classId = req.query.classId ? Number(req.query.classId) : undefined;
      const fromDate = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const toDate = typeof req.query.to === 'string' ? req.query.to.trim() : '';

      const [allClasses, allSubjects, allStudents, allSessions, allRecords] =
        await Promise.all([
          db.select().from(classes).orderBy(classes.yearNumber),
          db.select().from(subjects).orderBy(subjects.code),
          db.select().from(students).orderBy(students.rollNumber),
          db.select().from(attendanceSessions).orderBy(desc(attendanceSessions.sessionDate)),
          db.select().from(attendanceRecords),
        ]);

      const classMap = new Map(allClasses.map((c) => [c.id, c]));
      const filteredSessions = allSessions.filter((s) => {
        if (classId && Number.isInteger(classId) && s.classId !== classId) return false;
        if (fromDate && s.sessionDate < fromDate) return false;
        if (toDate && s.sessionDate > toDate) return false;
        return true;
      });
      const sessionSet = new Set(filteredSessions.map((s) => s.id));
      const sessionMap = new Map(filteredSessions.map((s) => [s.id, s]));
      const filteredRecords = allRecords.filter((r) => sessionSet.has(r.sessionId));

      if (reportType === 'subject') {
        const rows = allSubjects
          .filter((s) => !classId || s.classId === classId)
          .map((sub) => {
            const recs = filteredRecords.filter(
              (r) => sessionMap.get(r.sessionId)?.subjectId === sub.id
            );
            const p = recs.filter((r) => r.status === 'PRESENT').length;
            const l = recs.filter((r) => r.status === 'LATE').length;
            const a = recs.filter((r) => r.status === 'ABSENT').length;
            return {
              code: sub.code,
              name: sub.name,
              class: classMap.get(sub.classId)?.shortCode ?? '',
              type: sub.type,
              sessions: filteredSessions.filter((s) => s.subjectId === sub.id).length,
              present: p,
              late: l,
              absent: a,
              percentage: computeAttendancePercentage(p, l, recs.length),
            };
          });
        res.json({ type: 'subject', rows });
        return;
      }

      if (reportType === 'class') {
        const rows = allClasses
          .filter((c) => !classId || c.id === classId)
          .map((cls) => {
            const recs = filteredRecords.filter(
              (r) => sessionMap.get(r.sessionId)?.classId === cls.id
            );
            const p = recs.filter((r) => r.status === 'PRESENT').length;
            const l = recs.filter((r) => r.status === 'LATE').length;
            const a = recs.filter((r) => r.status === 'ABSENT').length;
            return {
              class: cls.shortCode,
              name: cls.name,
              students: allStudents.filter((st) => st.classId === cls.id).length,
              sessions: filteredSessions.filter((s) => s.classId === cls.id).length,
              present: p,
              late: l,
              absent: a,
              percentage: computeAttendancePercentage(p, l, recs.length),
            };
          });
        res.json({ type: 'class', rows });
        return;
      }

      // student or defaulter report
      const rows = allStudents
        .filter((st) => !classId || st.classId === classId)
        .map((st) => {
          const recs = filteredRecords.filter((r) => r.studentId === st.id);
          const p = recs.filter((r) => r.status === 'PRESENT').length;
          const l = recs.filter((r) => r.status === 'LATE').length;
          const a = recs.filter((r) => r.status === 'ABSENT').length;
          const pct = computeAttendancePercentage(p, l, recs.length);
          return {
            prn: st.prn,
            rollNumber: st.rollNumber,
            fullName: st.fullName,
            class: classMap.get(st.classId)?.shortCode ?? '',
            present: p,
            late: l,
            absent: a,
            total: recs.length,
            percentage: pct,
            status: getAttendanceHealth(pct),
          };
        })
        .filter((r) => (reportType === 'defaulter' ? r.total > 0 && r.percentage < 75 : true))
        .sort((a, b) => a.percentage - b.percentage);

      res.json({ type: reportType, rows });
    } catch (err) {
      console.error('Report query error:', err);
      res.status(500).json({ error: 'Unable to generate report.' });
    }
  }
);

// --- NOTIFICATIONS ---
router.get('/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const rows = await db
      .select()
      .from(notifications)
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    const visible = rows.filter(
      (n) =>
        n.userId === user.id ||
        (n.userId === null && n.roleTarget === user.role) ||
        (n.userId === null && n.roleTarget === null)
    );
    res.json({ notifications: visible });
  } catch {
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

router.patch(
  '/notifications/read-all',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const user = req.authUser!;
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(
          or(
            eq(notifications.userId, user.id),
            eq(notifications.roleTarget, user.role)
          )
        );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to update notifications.' });
    }
  }
);

router.patch(
  '/notifications/:id/read',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    try {
      const user = req.authUser!;
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(
          and(
            eq(notifications.id, id),
            or(
              eq(notifications.userId, user.id),
              eq(notifications.roleTarget, user.role)
            )
          )
        );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to update notification.' });
    }
  }
);

export default router;
