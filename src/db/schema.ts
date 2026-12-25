import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['ADMIN', 'TEACHER', 'STUDENT']);
export const accountStatusEnum = pgEnum('account_status', ['ACTIVE', 'INACTIVE']);
export const subjectTypeEnum = pgEnum('subject_type', ['THEORY', 'PRACTICAL']);
export const attendanceStatusEnum = pgEnum('attendance_status', [
  'PRESENT',
  'ABSENT',
  'LATE',
]);
export const leaveStatusEnum = pgEnum('leave_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
]);

export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  description: text('description'),
  headName: text('head_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'restrict' })
    .notNull(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  durationYears: integer('duration_years').default(3).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  label: text('label').notNull().unique(), // e.g., 2026-27
  isCurrent: boolean('is_current').default(false).notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const semesters = pgTable(
  'semesters',
  {
    id: serial('id').primaryKey(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    number: integer('number').notNull(), // 1..6
    label: text('label').notNull(), // Semester I
    isActive: boolean('is_active').default(true).notNull(),
  },
  (table) => [uniqueIndex('semesters_year_num_idx').on(table.academicYearId, table.number)]
);

export const classes = pgTable('classes', {
  id: serial('id').primaryKey(),
  courseId: integer('course_id')
    .references(() => courses.id, { onDelete: 'restrict' })
    .notNull(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id, { onDelete: 'restrict' })
    .notNull(),
  name: text('name').notNull(), // FY B.Sc. CS, SY B.Sc. CS, TY B.Sc. CS
  shortCode: text('short_code').notNull().unique(), // FY, SY, TY
  yearNumber: integer('year_number').notNull(), // 1, 2, 3
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const divisions = pgTable(
  'divisions',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(), // A, B
    capacity: integer('capacity').default(60).notNull(),
    classTeacherId: integer('class_teacher_id'),
  },
  (table) => [uniqueIndex('divisions_class_name_idx').on(table.classId, table.name)]
);

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(), // Firebase Auth UID when signed in with Google
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash'), // scrypt salt:hash for email/password sign-in
  role: userRoleEnum('role').default('STUDENT').notNull(),
  status: accountStatusEnum('status').default('ACTIVE').notNull(),
  mobile: text('mobile'),
  avatarUrl: text('avatar_url'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const teachers = pgTable('teachers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  employeeCode: text('employee_code').notNull().unique(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'restrict' })
    .notNull(),
  designation: text('designation').notNull(),
  qualification: text('qualification'),
  joiningDate: text('joining_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    fullName: text('full_name').notNull(),
    prn: text('prn').notNull().unique(),
    rollNumber: text('roll_number').notNull(),
    email: text('email').notNull().unique(),
    mobile: text('mobile'),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'restrict' })
      .notNull(),
    divisionId: integer('division_id')
      .references(() => divisions.id, { onDelete: 'restrict' })
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'restrict' })
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id, { onDelete: 'restrict' })
      .notNull(),
    admissionDate: text('admission_date'),
    status: accountStatusEnum('status').default('ACTIVE').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('students_class_div_roll_idx').on(
      table.classId,
      table.divisionId,
      table.rollNumber
    ),
    index('students_class_idx').on(table.classId),
  ]
);

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  type: subjectTypeEnum('type').default('THEORY').notNull(),
  credits: integer('credits').default(4).notNull(),
  classId: integer('class_id')
    .references(() => classes.id, { onDelete: 'cascade' })
    .notNull(),
  semesterId: integer('semester_id')
    .references(() => semesters.id, { onDelete: 'restrict' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const classSubjects = pgTable(
  'class_subjects',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    divisionId: integer('division_id')
      .references(() => divisions.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [
    uniqueIndex('class_subjects_unique_idx').on(
      table.classId,
      table.divisionId,
      table.subjectId
    ),
  ]
);

export const teacherAssignments = pgTable(
  'teacher_assignments',
  {
    id: serial('id').primaryKey(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    divisionId: integer('division_id')
      .references(() => divisions.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('teacher_assignments_unique_idx').on(
      table.teacherId,
      table.classId,
      table.divisionId,
      table.subjectId
    ),
  ]
);

export const timetablePeriods = pgTable(
  'timetable_periods',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    divisionId: integer('division_id')
      .references(() => divisions.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id, { onDelete: 'restrict' })
      .notNull(),
    dayOfWeek: text('day_of_week').notNull(), // Monday..Saturday
    periodNumber: integer('period_number').notNull(), // 1..6
    startTime: text('start_time').notNull(), // 09:00
    endTime: text('end_time').notNull(), // 10:00
    room: text('room').notNull(),
    sessionType: subjectTypeEnum('session_type').default('THEORY').notNull(),
    batchName: text('batch_name'), // e.g. Batch A1
    substituteTeacherId: integer('substitute_teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('timetable_teacher_day_idx').on(table.teacherId, table.dayOfWeek),
    index('timetable_room_day_idx').on(table.room, table.dayOfWeek),
  ]
);

export const holidays = pgTable('holidays', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  holidayDate: text('holiday_date').notNull().unique(), // YYYY-MM-DD
  type: text('type').default('Holiday').notNull(), // Holiday | Exam | Event
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'restrict' })
      .notNull(),
    divisionId: integer('division_id')
      .references(() => divisions.id, { onDelete: 'restrict' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'restrict' })
      .notNull(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id, { onDelete: 'restrict' })
      .notNull(),
    sessionDate: text('session_date').notNull(), // YYYY-MM-DD
    periodLabel: text('period_label').notNull(), // Period 1, Period 2, Lab 1
    sessionType: subjectTypeEnum('session_type').default('THEORY').notNull(),
    topicCovered: text('topic_covered'),
    editWindowHours: integer('edit_window_hours').default(48).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('attendance_sessions_unique_idx').on(
      table.classId,
      table.divisionId,
      table.subjectId,
      table.sessionDate,
      table.periodLabel
    ),
    index('attendance_sessions_date_idx').on(table.sessionDate),
  ]
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => attendanceSessions.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    status: attendanceStatusEnum('status').notNull(),
    remarks: text('remarks'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('attendance_records_unique_idx').on(table.sessionId, table.studentId),
    index('attendance_records_student_idx').on(table.studentId),
  ]
);

export const leaveApplications = pgTable('leave_applications', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => students.id, { onDelete: 'cascade' })
    .notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  reason: text('reason').notNull(),
  description: text('description').notNull(),
  attachmentName: text('attachment_name'),
  attachmentMime: text('attachment_mime'),
  status: leaveStatusEnum('status').default('PENDING').notNull(),
  reviewedByTeacherId: integer('reviewed_by_teacher_id').references(() => teachers.id, {
    onDelete: 'set null',
  }),
  reviewedByAdminUserId: integer('reviewed_by_admin_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  teacherRemarks: text('teacher_remarks'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    roleTarget: userRoleEnum('role_target'),
    title: text('title').notNull(),
    message: text('message').notNull(),
    category: text('category').default('GENERAL').notNull(), // ATTENDANCE | LEAVE | IMPORT | TIMETABLE | SYSTEM
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_idx').on(table.userId, table.isRead)]
);

export const studentImports = pgTable('student_imports', {
  id: serial('id').primaryKey(),
  uploadedByUserId: integer('uploaded_by_user_id')
    .references(() => users.id, { onDelete: 'set null' }),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(),
  classId: integer('class_id')
    .references(() => classes.id, { onDelete: 'restrict' })
    .notNull(),
  divisionId: integer('division_id')
    .references(() => divisions.id, { onDelete: 'restrict' })
    .notNull(),
  totalRows: integer('total_rows').notNull(),
  importedCount: integer('imported_count').notNull(),
  skippedCount: integer('skipped_count').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    actionType: text('action_type').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    previousValue: jsonb('previous_value'),
    newValue: jsonb('new_value'),
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)]
);
