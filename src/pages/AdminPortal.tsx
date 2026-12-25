import { useEffect, useState, type FormEvent } from 'react';
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Upload,
  FileText,
  ClipboardList,
  ShieldAlert,
  Plus,
  Search,
  Trash2,
  KeyRound,
  AlertTriangle,
  Loader2,
  Eye,
} from 'lucide-react';
import { PortalLayout, type NavItem } from '../layouts/PortalLayout';
import {
  AttendanceHeatmap,
  AttendanceTrendChart,
  ClassComparisonChart,
} from '../components/AttendanceAnalyticsCharts';
import { MarkAttendanceModule } from '../components/MarkAttendanceModule';
import { StudentImportWizard } from '../components/StudentImportWizard';
import { ReportsModule } from '../components/ReportsModule';
import { LeavesModule } from '../components/LeavesModule';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { MetaResponse } from '../types/attendEase';

interface AdminDashboardData {
  kpis: {
    totalStudents: number;
    totalTeachers: number;
    totalClasses: number;
    totalSubjects: number;
    todayAttendance: number;
    latestSessionDate: string;
    averageAttendance: number;
    below75Count: number;
    pendingLeaves: number;
  };
  trends: Array<{ date: string; label: string; percentage: number; present: number; absent: number; total: number }>;
  classWise: Array<{ classId: number; shortCode: string; name: string; percentage: number; studentCount: number; totalSessions: number }>;
  subjectWise: Array<{ subjectId: number; code: string; name: string; classShortCode: string; type: string; sessions: number; percentage: number }>;
  defaulters: Array<{ id: number; fullName: string; prn: string; rollNumber: string; classShortCode: string; percentage: number; health: string; attended: number; total: number; classesNeeded: number }>;
  todayTimetableDay: string;
  todayTimetable: Array<{ id: number; classShortCode: string; subjectCode: string; subjectName: string; teacherName: string; startTime: string; endTime: string; room: string; sessionType: string; batchName: string | null }>;
  upcomingHolidays: Array<{ id: number; title: string; holidayDate: string; type: string }>;
  recentActivities: Array<{ id: number; actorName: string; actorRole: string; actionType: string; summary: string; createdAt: string }>;
  insights: Array<{ title: string; detail: string; tone: 'info' | 'warning' | 'success' }>;
}

interface StudentListRow {
  id: number;
  fullName: string;
  prn: string;
  rollNumber: string;
  email: string;
  mobile: string | null;
  classId: number;
  classShortCode: string;
  divisionName: string;
  status: 'ACTIVE' | 'INACTIVE';
  attendancePercentage: number;
  attendedLectures: number;
  totalLectures: number;
  health: string;
}

interface TeacherListRow {
  id: number;
  employeeCode: string;
  fullName: string;
  email: string;
  designation: string;
  qualification: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  sessionsConducted: number;
  assignments: Array<{ id: number; classShortCode: string; subjectCode: string }>;
}

interface TimetablePeriodRow {
  id: number;
  dayOfWeek: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  room: string;
  sessionType: string;
  classShortCode: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
}

interface HolidayRow {
  id: number;
  title: string;
  holidayDate: string;
  type: string;
  description: string | null;
}

interface AuditLogRow {
  id: number;
  actorName: string;
  actorRole: string;
  actionType: string;
  entityType: string;
  summary: string;
  createdAt: string;
}

const ADMIN_NAV: NavItem[] = [
  { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'attendance', label: 'Mark Attendance', icon: <CheckSquare className="w-4 h-4" /> },
  { id: 'students', label: 'Students', icon: <GraduationCap className="w-4 h-4" /> },
  { id: 'teachers', label: 'Faculty', icon: <Users className="w-4 h-4" /> },
  { id: 'academics', label: 'Academics', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'timetable', label: 'Timetable & Holidays', icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'imports', label: 'Import Students', icon: <Upload className="w-4 h-4" /> },
  { id: 'leaves', label: 'Leave Requests', icon: <ClipboardList className="w-4 h-4" /> },
  { id: 'reports', label: 'Reports & Exports', icon: <FileText className="w-4 h-4" /> },
  { id: 'audit', label: 'Audit Logs', icon: <ShieldAlert className="w-4 h-4" /> },
];

export function AdminPortal({
  onPreviewRole,
}: {
  onPreviewRole: (mode: 'ADMIN' | 'TEACHER' | 'STUDENT') => void;
}) {
  const { pushToast, liveRevision } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [students, setStudents] = useState<StudentListRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherListRow[]>([]);
  const [timetable, setTimetable] = useState<TimetablePeriodRow[]>([]);
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState('');
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [showAddTeacher, setShowAddTeacher] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<{ type: 'teacher' | 'student'; id: number; name: string } | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Form states
  const [studentForm, setStudentForm] = useState({
    fullName: '',
    prn: '',
    rollNumber: '',
    email: '',
    mobile: '',
    classId: 0,
    password: '',
  });
  const [teacherForm, setTeacherForm] = useState({
    fullName: '',
    email: '',
    employeeCode: '',
    designation: 'Assistant Professor',
    qualification: 'M.Sc. Computer Science',
    password: '',
  });
  const [subjectForm, setSubjectForm] = useState({
    code: '',
    name: '',
    type: 'THEORY' as 'THEORY' | 'PRACTICAL',
    credits: 4,
    classId: 0,
    teacherId: 0,
  });
  const [holidayForm, setHolidayForm] = useState({
    title: '',
    holidayDate: '',
    type: 'Holiday' as 'Holiday' | 'Exam' | 'Event',
    description: '',
  });
  const [periodForm, setPeriodForm] = useState({
    classId: 0,
    subjectId: 0,
    teacherId: 0,
    dayOfWeek: 'Monday' as 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday',
    periodNumber: 4,
    startTime: '14:00',
    endTime: '15:00',
    room: 'Room 201',
    sessionType: 'THEORY' as 'THEORY' | 'PRACTICAL',
  });

  const loadAll = async () => {
    try {
      const [metaRes, dashRes, stuRes, tchRes, ttRes, holRes, audRes] =
        await Promise.all([
          apiFetch('/api/meta'),
          apiFetch('/api/dashboard/admin'),
          apiFetch('/api/students'),
          apiFetch('/api/teachers'),
          apiFetch('/api/timetable'),
          apiFetch('/api/holidays'),
          apiFetch('/api/audit-logs'),
        ]);
      if (metaRes.ok) {
        const m: MetaResponse = await metaRes.json();
        setMeta(m);
        setStudentForm((f) => ({ ...f, classId: f.classId || m.classes[0]?.id || 0 }));
        setSubjectForm((f) => ({
          ...f,
          classId: f.classId || m.classes[0]?.id || 0,
          teacherId: f.teacherId || m.teachers[0]?.id || 0,
        }));
        setPeriodForm((f) => ({
          ...f,
          classId: f.classId || m.classes[0]?.id || 0,
          subjectId: f.subjectId || m.subjects[0]?.id || 0,
          teacherId: f.teacherId || m.teachers[0]?.id || 0,
        }));
      }
      if (dashRes.ok) setDashboard(await dashRes.json());
      if (stuRes.ok) setStudents((await stuRes.json()).students || []);
      if (tchRes.ok) setTeachers((await tchRes.json()).teachers || []);
      if (ttRes.ok) setTimetable((await ttRes.json()).periods || []);
      if (holRes.ok) setHolidays((await holRes.json()).holidays || []);
      if (audRes.ok) setAuditLogs((await audRes.json()).logs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [liveRevision]);

  const handleAddStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!meta) return;
    const div = meta.divisions.find((d) => d.classId === studentForm.classId);
    const cls = meta.classes.find((c) => c.id === studentForm.classId);
    const semNum = cls?.yearNumber === 1 ? 1 : cls?.yearNumber === 2 ? 3 : 5;
    const sem = meta.semesters.find((s) => s.number === semNum) ?? meta.semesters[0];
    const ay = meta.academicYears.find((y) => y.isCurrent) ?? meta.academicYears[0];

    const res = await apiFetch('/api/students', {
      method: 'POST',
      body: JSON.stringify({
        fullName: studentForm.fullName,
        prn: studentForm.prn,
        rollNumber: studentForm.rollNumber,
        email: studentForm.email,
        mobile: studentForm.mobile || undefined,
        classId: studentForm.classId,
        divisionId: div?.id,
        academicYearId: ay?.id,
        semesterId: sem?.id,
        password: studentForm.password || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast(data.error || 'Could not add student.', 'error');
      return;
    }
    pushToast(`Added ${data.student.fullName}.`, 'success');
    setShowAddStudent(false);
    setStudentForm({ ...studentForm, fullName: '', prn: '', rollNumber: '', email: '', mobile: '', password: '' });
    loadAll();
  };

  const handleAddTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!meta) return;
    const res = await apiFetch('/api/teachers', {
      method: 'POST',
      body: JSON.stringify({
        ...teacherForm,
        departmentId: meta.departments[0]?.id,
        password: teacherForm.password || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast(data.error || 'Could not add teacher.', 'error');
      return;
    }
    pushToast(`Added faculty ${data.teacher.fullName}.`, 'success');
    setShowAddTeacher(false);
    setTeacherForm({ ...teacherForm, fullName: '', email: '', employeeCode: '', password: '' });
    loadAll();
  };

  const handleSetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordTarget || newPassword.length < 8) {
      pushToast('Password must be at least 8 characters.', 'error');
      return;
    }
    const url =
      passwordTarget.type === 'teacher'
        ? `/api/teachers/${passwordTarget.id}/password`
        : `/api/students/${passwordTarget.id}`;
    const res = await apiFetch(url, {
      method: 'PATCH',
      body: JSON.stringify({ password: newPassword }),
    });
    if (!res.ok) {
      const data = await res.json();
      pushToast(data.error || 'Failed to set password.', 'error');
      return;
    }
    pushToast(`Login password updated for ${passwordTarget.name}.`, 'success');
    setPasswordTarget(null);
    setNewPassword('');
  };

  const handleAddSubject = async (e: FormEvent) => {
    e.preventDefault();
    if (!meta) return;
    const cls = meta.classes.find((c) => c.id === subjectForm.classId);
    const semNum = cls?.yearNumber === 1 ? 1 : cls?.yearNumber === 2 ? 3 : 5;
    const sem = meta.semesters.find((s) => s.number === semNum) ?? meta.semesters[0];
    const res = await apiFetch('/api/subjects', {
      method: 'POST',
      body: JSON.stringify({
        ...subjectForm,
        semesterId: sem.id,
        teacherId: subjectForm.teacherId || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast(data.error || 'Could not add subject.', 'error');
      return;
    }
    pushToast(`Added subject ${data.subject.code}.`, 'success');
    setSubjectForm({ ...subjectForm, code: '', name: '' });
    loadAll();
  };

  const handleAddHoliday = async (e: FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/holidays', {
      method: 'POST',
      body: JSON.stringify(holidayForm),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast(data.error || 'Could not add holiday.', 'error');
      return;
    }
    pushToast(`Added ${data.holiday.title}.`, 'success');
    setHolidayForm({ title: '', holidayDate: '', type: 'Holiday', description: '' });
    loadAll();
  };

  const handleAddPeriod = async (e: FormEvent) => {
    e.preventDefault();
    if (!meta) return;
    const div = meta.divisions.find((d) => d.classId === periodForm.classId);
    const res = await apiFetch('/api/timetable', {
      method: 'POST',
      body: JSON.stringify({ ...periodForm, divisionId: div?.id }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast(data.error || 'Schedule conflict detected.', 'error');
      return;
    }
    pushToast('Timetable slot scheduled.', 'success');
    loadAll();
  };

  const activeLabel = ADMIN_NAV.find((n) => n.id === activeTab)?.label ?? 'Dashboard';
  const filteredStudents = students.filter((st) => {
    if (studentClassFilter && String(st.classId) !== studentClassFilter) return false;
    const q = studentSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      st.fullName.toLowerCase().includes(q) ||
      st.prn.toLowerCase().includes(q) ||
      st.rollNumber.toLowerCase().includes(q)
    );
  });

  const headerActions = (
    <div className="hidden sm:flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
      <button
        type="button"
        onClick={() => onPreviewRole('ADMIN')}
        className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium shadow-sm cursor-pointer"
      >
        Admin
      </button>
      <button
        type="button"
        onClick={() => onPreviewRole('TEACHER')}
        title="Preview Teacher portal (Admin only)"
        className="px-2.5 py-1 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
      >
        <Eye className="w-3 h-3" /> Teacher
      </button>
      <button
        type="button"
        onClick={() => onPreviewRole('STUDENT')}
        title="Preview Student portal (Admin only)"
        className="px-2.5 py-1 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
      >
        <Eye className="w-3 h-3" /> Student
      </button>
    </div>
  );

  return (
    <PortalLayout
      portalTitle="HOD / Admin Portal"
      role="ADMIN"
      navItems={ADMIN_NAV}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      activeLabel={activeLabel}
      headerActions={headerActions}
    >
      {loading || !meta || !dashboard ? (
        <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#5146E5]" />
          Loading live college analytics...
        </div>
      ) : (
        <>
          {/* OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6 animate-reveal">
              {/* Gradient Primary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl p-5 bg-gradient-to-br from-[#101A35] to-[#1E2E5C] text-white shadow-sm">
                  <p className="text-xs text-slate-300">Average Attendance</p>
                  <p className="mt-2 text-3xl font-mono font-bold tabular-nums">
                    {dashboard.kpis.averageAttendance}%
                  </p>
                  <p className="mt-1 text-xs text-slate-300">
                    {dashboard.kpis.latestSessionDate
                      ? `Latest day (${dashboard.kpis.latestSessionDate}): ${dashboard.kpis.todayAttendance}%`
                      : 'No sessions recorded yet'}
                  </p>
                </div>
                <div className="rounded-2xl p-5 bg-gradient-to-br from-[#5146E5] to-[#2563EB] text-white shadow-sm">
                  <p className="text-xs text-indigo-100">Total Students</p>
                  <p className="mt-2 text-3xl font-mono font-bold tabular-nums">
                    {dashboard.kpis.totalStudents}
                  </p>
                  <p className="mt-1 text-xs text-indigo-100">
                    FY · SY · TY B.Sc. CS ({dashboard.kpis.totalClasses} classes)
                  </p>
                </div>
                <div className="rounded-2xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Below 75% (Defaulter Radar)</p>
                  <p className="mt-2 text-3xl font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    {dashboard.kpis.below75Count}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Students needing follow-up</p>
                </div>
                <div className="rounded-2xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pending Leave Requests</p>
                  <p className="mt-2 text-3xl font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                    {dashboard.kpis.pendingLeaves}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {dashboard.kpis.totalTeachers} faculty · {dashboard.kpis.totalSubjects} subjects
                  </p>
                </div>
              </div>

              {/* Smart Insights + Quick Actions */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Attendance Trend
                    </h2>
                    <span className="text-xs font-mono text-slate-500">Conducted sessions</span>
                  </div>
                  <AttendanceTrendChart data={dashboard.trends} />
                </div>

                <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Smart Insights
                  </h2>
                  <div className="space-y-3">
                    {dashboard.insights.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Insights will appear once students and attendance sessions are recorded.
                      </p>
                    ) : (
                      dashboard.insights.map((ins, i) => (
                        <div
                          key={i}
                          className={`p-3 rounded-xl border text-xs leading-relaxed ${
                            ins.tone === 'warning'
                              ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200'
                              : ins.tone === 'success'
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                              : 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-200'
                          }`}
                        >
                          <p className="font-semibold">{ins.title}</p>
                          <p className="mt-0.5 opacity-85">{ins.detail}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('attendance')}
                      className="px-3 py-2 text-xs font-medium rounded-lg bg-[#5146E5] text-white hover:bg-[#4338CA] cursor-pointer"
                    >
                      Mark Attendance
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('reports')}
                      className="px-3 py-2 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      Generate Report
                    </button>
                  </div>
                </div>
              </div>

              {/* Class Comparison + Heatmap */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
                    Class-Wise Comparison (FY / SY / TY)
                  </h2>
                  <ClassComparisonChart data={dashboard.classWise} />
                </div>

                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Attendance Heatmap
                    </h2>
                    <span className="text-xs text-slate-500">Green ≥75% · Amber 60–74% · Red &lt;60%</span>
                  </div>
                  <AttendanceHeatmap trends={dashboard.trends} />

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                      {dashboard.todayTimetableDay}&rsquo;s Timetable
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {dashboard.todayTimetable.length === 0 ? (
                        <p className="text-xs text-slate-500 col-span-full">
                          No lectures scheduled for {dashboard.todayTimetableDay} yet.
                        </p>
                      ) : (
                        dashboard.todayTimetable.slice(0, 4).map((slot) => (
                          <div
                            key={slot.id}
                            className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs"
                          >
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {slot.classShortCode} · {slot.subjectCode}
                            </p>
                            <p className="text-slate-500 mt-0.5 font-mono">
                              {slot.startTime}–{slot.endTime} · {slot.room}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Defaulter Radar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600" aria-hidden="true" />
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Defaulter Radar (Below 75% Threshold)
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('reports')}
                    className="text-xs font-medium text-[#5146E5] dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Export defaulter list
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm min-w-[640px]">
                    <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                      <tr>
                        <th className="py-3 px-5">Student</th>
                        <th className="py-3 px-4">Class / Roll</th>
                        <th className="py-3 px-4 text-right">Attended</th>
                        <th className="py-3 px-4 text-right">Percentage</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-5 text-right">Classes to 75%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dashboard.defaulters.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                            {dashboard.kpis.totalStudents === 0
                              ? 'No student records added yet.'
                              : 'All students are at or above 75% attendance.'}
                          </td>
                        </tr>
                      ) : (
                        dashboard.defaulters.map((d) => (
                          <tr key={d.id}>
                            <td className="py-3 px-5 font-medium text-slate-900 dark:text-white">
                              {d.fullName}
                              <span className="block text-xs font-mono font-normal text-slate-500">
                                {d.prn}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                              {d.classShortCode} · Roll {d.rollNumber}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              {d.attended}/{d.total}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                              {d.percentage}%
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`text-xs font-semibold ${
                                  d.health === 'Critical'
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {d.health}
                              </span>
                            </td>
                            <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              +{d.classesNeeded} lectures
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* MARK ATTENDANCE */}
          {activeTab === 'attendance' && (
            <MarkAttendanceModule meta={meta} onSaved={loadAll} />
          )}

          {/* STUDENTS */}
          {activeTab === 'students' && (
            <div className="space-y-5 animate-reveal">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Search name, PRN, roll..."
                      className="h-10 pl-9 pr-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <select
                    value={studentClassFilter}
                    onChange={(e) => setStudentClassFilter(e.target.value)}
                    className="h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">All Classes</option>
                    {meta.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.shortCode} · {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddStudent(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5146E5] hover:bg-[#4338CA] text-white text-sm font-medium cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Student
                </button>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-sm min-w-[760px]">
                  <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Roll</th>
                      <th className="py-3 px-4">Name &amp; Email</th>
                      <th className="py-3 px-4">PRN</th>
                      <th className="py-3 px-4">Class</th>
                      <th className="py-3 px-4 text-right">Attendance</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                          No students found. Click Add Student or import a list to get started.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono tabular-nums">{st.rollNumber}</td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900 dark:text-white">{st.fullName}</p>
                          <p className="text-xs text-slate-500">{st.email}</p>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs">{st.prn}</td>
                        <td className="py-3 px-4">{st.classShortCode} - {st.divisionName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <span
                            className={
                              st.health === 'Safe'
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : st.health === 'Warning'
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-rose-700 dark:text-rose-400 font-semibold'
                            }
                          >
                            {st.attendancePercentage}%
                          </span>
                          <span className="block text-[11px] text-slate-400">
                            {st.attendedLectures}/{st.totalLectures}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Set login password"
                              onClick={() =>
                                setPasswordTarget({ type: 'student', id: st.id, name: st.fullName })
                              }
                              className="p-1.5 text-slate-500 hover:text-[#5146E5] cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              title="Remove student"
                              onClick={async () => {
                                const res = await apiFetch(`/api/students/${st.id}`, {
                                  method: 'DELETE',
                                });
                                if (res.ok) {
                                  pushToast(`Removed ${st.fullName}.`, 'info');
                                  loadAll();
                                }
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TEACHERS */}
          {activeTab === 'teachers' && (
            <div className="space-y-5 animate-reveal">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowAddTeacher(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5146E5] hover:bg-[#4338CA] text-white text-sm font-medium cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Faculty Member
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {teachers.map((t) => (
                  <div
                    key={t.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-mono text-slate-500">{t.employeeCode}</p>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          {t.fullName}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {t.designation} · {t.qualification}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">{t.email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPasswordTarget({ type: 'teacher', id: t.id, name: t.fullName })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Set Password
                      </button>
                    </div>
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {t.sessionsConducted}
                      </span>{' '}
                      attendance sessions · Assigned:{' '}
                      {t.assignments.map((a) => `${a.classShortCode}-${a.subjectCode}`).join(', ') || 'None'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ACADEMICS */}
          {activeTab === 'academics' && (
            <div className="space-y-6 animate-reveal">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {meta.classes.map((c) => {
                  const cw = dashboard.classWise.find((x) => x.classId === c.id);
                  return (
                    <div
                      key={c.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5"
                    >
                      <p className="text-xs font-mono text-[#5146E5] dark:text-indigo-400 font-semibold">
                        {c.shortCode} · Year {c.yearNumber}
                      </p>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mt-1">
                        {c.name}
                      </h3>
                      <p className="text-xs text-slate-500 mt-2 font-mono">
                        {cw?.studentCount ?? 0} students · {cw?.percentage ?? 0}% avg
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Add Subject
                </h2>
                <form onSubmit={handleAddSubject} className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                  <input
                    required
                    value={subjectForm.code}
                    onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })}
                    placeholder="Code (e.g. CS304)"
                    className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    required
                    value={subjectForm.name}
                    onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                    placeholder="Subject Name"
                    className="h-10 px-3 text-sm sm:col-span-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <select
                    value={subjectForm.classId}
                    onChange={(e) => setSubjectForm({ ...subjectForm, classId: Number(e.target.value) })}
                    className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {meta.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.shortCode}
                      </option>
                    ))}
                  </select>
                  <select
                    value={subjectForm.type}
                    onChange={(e) =>
                      setSubjectForm({ ...subjectForm, type: e.target.value as 'THEORY' | 'PRACTICAL' })
                    }
                    className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="THEORY">Theory</option>
                    <option value="PRACTICAL">Practical</option>
                  </select>
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-lg bg-[#5146E5] hover:bg-[#4338CA] text-white text-sm font-medium cursor-pointer"
                  >
                    Add
                  </button>
                </form>

                <div className="overflow-x-auto pt-3 border-t border-slate-100 dark:border-slate-800">
                  <table className="w-full text-left text-sm min-w-[540px]">
                    <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Code</th>
                        <th className="py-2.5 px-3">Subject</th>
                        <th className="py-2.5 px-3">Class</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3 text-right">Avg Attendance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dashboard.subjectWise.map((sub) => (
                        <tr key={sub.subjectId}>
                          <td className="py-2.5 px-3 font-mono font-semibold">{sub.code}</td>
                          <td className="py-2.5 px-3">{sub.name}</td>
                          <td className="py-2.5 px-3">{sub.classShortCode}</td>
                          <td className="py-2.5 px-3 text-xs text-slate-500">{sub.type}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {sub.percentage}% ({sub.sessions} sessions)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TIMETABLE & HOLIDAYS */}
          {activeTab === 'timetable' && (
            <div className="space-y-6 animate-reveal">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Schedule Timetable Period (Conflict-Checked)
                </h2>
                <form onSubmit={handleAddPeriod} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                  <select
                    value={periodForm.classId}
                    onChange={(e) => setPeriodForm({ ...periodForm, classId: Number(e.target.value) })}
                    className="h-9 px-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {meta.classes.map((c) => (
                      <option key={c.id} value={c.id}>{c.shortCode}</option>
                    ))}
                  </select>
                  <select
                    value={periodForm.subjectId}
                    onChange={(e) => setPeriodForm({ ...periodForm, subjectId: Number(e.target.value) })}
                    className="h-9 px-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {meta.subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.code}</option>
                    ))}
                  </select>
                  <select
                    value={periodForm.teacherId}
                    onChange={(e) => setPeriodForm({ ...periodForm, teacherId: Number(e.target.value) })}
                    className="h-9 px-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {meta.teachers.map((t) => (
                      <option key={t.id} value={t.id}>{t.fullName}</option>
                    ))}
                  </select>
                  <select
                    value={periodForm.dayOfWeek}
                    onChange={(e) =>
                      setPeriodForm({
                        ...periodForm,
                        dayOfWeek: e.target.value as typeof periodForm.dayOfWeek,
                      })
                    }
                    className="h-9 px-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                  <input
                    type="time"
                    value={periodForm.startTime}
                    onChange={(e) => setPeriodForm({ ...periodForm, startTime: e.target.value })}
                    className="h-9 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    type="time"
                    value={periodForm.endTime}
                    onChange={(e) => setPeriodForm({ ...periodForm, endTime: e.target.value })}
                    className="h-9 px-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    value={periodForm.room}
                    onChange={(e) => setPeriodForm({ ...periodForm, room: e.target.value })}
                    placeholder="Room"
                    className="h-9 px-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3 rounded-lg bg-[#5146E5] text-white text-xs font-medium cursor-pointer"
                  >
                    Add Slot
                  </button>
                </form>

                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-left text-xs min-w-[640px]">
                    <thead className="text-slate-500 border-b border-slate-100 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Day</th>
                        <th className="py-2.5 px-3">Time</th>
                        <th className="py-2.5 px-3">Class</th>
                        <th className="py-2.5 px-3">Subject</th>
                        <th className="py-2.5 px-3">Faculty</th>
                        <th className="py-2.5 px-3">Room</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {timetable.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 px-3 font-medium">{p.dayOfWeek}</td>
                          <td className="py-2.5 px-3 font-mono">{p.startTime}–{p.endTime}</td>
                          <td className="py-2.5 px-3">{p.classShortCode}</td>
                          <td className="py-2.5 px-3">{p.subjectCode} · {p.subjectName}</td>
                          <td className="py-2.5 px-3">{p.teacherName}</td>
                          <td className="py-2.5 px-3">{p.room}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Academic Holidays &amp; Events
                </h2>
                <form onSubmit={handleAddHoliday} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    required
                    value={holidayForm.title}
                    onChange={(e) => setHolidayForm({ ...holidayForm, title: e.target.value })}
                    placeholder="Holiday / Event title"
                    className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    required
                    type="date"
                    value={holidayForm.holidayDate}
                    onChange={(e) => setHolidayForm({ ...holidayForm, holidayDate: e.target.value })}
                    className="h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <select
                    value={holidayForm.type}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, type: e.target.value as 'Holiday' | 'Exam' | 'Event' })
                    }
                    className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="Holiday">Holiday</option>
                    <option value="Exam">Exam</option>
                    <option value="Event">Event</option>
                  </select>
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-lg bg-[#5146E5] text-white text-sm font-medium cursor-pointer"
                  >
                    Add Date
                  </button>
                </form>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                  {holidays.map((h) => (
                    <div
                      key={h.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-medium text-sm text-slate-900 dark:text-white">{h.title}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {h.holidayDate} · {h.type}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/holidays/${h.id}`, { method: 'DELETE' });
                          loadAll();
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'imports' && <StudentImportWizard meta={meta} onImported={loadAll} />}
          {activeTab === 'leaves' && <LeavesModule onReviewed={loadAll} />}
          {activeTab === 'reports' && <ReportsModule meta={meta} />}

          {/* AUDIT LOGS */}
          {activeTab === 'audit' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden animate-reveal">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[680px]">
                  <thead className="text-slate-500 border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Actor</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">Entity</th>
                      <th className="py-3 px-4">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-medium">
                          {log.actorName} <span className="text-slate-400">({log.actorRole})</span>
                        </td>
                        <td className="py-3 px-4 font-mono">{log.actionType}</td>
                        <td className="py-3 px-4 font-mono text-slate-500">{log.entityType}</td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{log.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Modals */}
          {showAddStudent && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
              <form
                onSubmit={handleAddStudent}
                className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4"
              >
                <h3 className="font-display text-lg font-bold">Add Student</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input required placeholder="Full Name" value={studentForm.fullName} onChange={(e) => setStudentForm({ ...studentForm, fullName: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="PRN (e.g. PRN2026FY011)" value={studentForm.prn} onChange={(e) => setStudentForm({ ...studentForm, prn: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="Roll Number" value={studentForm.rollNumber} onChange={(e) => setStudentForm({ ...studentForm, rollNumber: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required type="email" placeholder="Email" value={studentForm.email} onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input placeholder="Mobile (optional)" value={studentForm.mobile} onChange={(e) => setStudentForm({ ...studentForm, mobile: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <select value={studentForm.classId} onChange={(e) => setStudentForm({ ...studentForm, classId: Number(e.target.value) })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg">
                    {meta.classes.map((c) => <option key={c.id} value={c.id}>{c.shortCode} · {c.name}</option>)}
                  </select>
                  <input type="password" placeholder="Initial password (min 8, opt)" value={studentForm.password} onChange={(e) => setStudentForm({ ...studentForm, password: e.target.value })} className="h-10 px-3 text-sm sm:col-span-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowAddStudent(false)} className="px-4 py-2 text-sm text-slate-600 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm bg-[#5146E5] text-white rounded-lg cursor-pointer">Save Student</button>
                </div>
              </form>
            </div>
          )}

          {showAddTeacher && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
              <form
                onSubmit={handleAddTeacher}
                className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4"
              >
                <h3 className="font-display text-lg font-bold">Add Faculty Member</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input required placeholder="Full Name" value={teacherForm.fullName} onChange={(e) => setTeacherForm({ ...teacherForm, fullName: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="Employee Code" value={teacherForm.employeeCode} onChange={(e) => setTeacherForm({ ...teacherForm, employeeCode: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required type="email" placeholder="College Email" value={teacherForm.email} onChange={(e) => setTeacherForm({ ...teacherForm, email: e.target.value })} className="h-10 px-3 text-sm sm:col-span-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required placeholder="Designation" value={teacherForm.designation} onChange={(e) => setTeacherForm({ ...teacherForm, designation: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input placeholder="Qualification" value={teacherForm.qualification} onChange={(e) => setTeacherForm({ ...teacherForm, qualification: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input type="password" placeholder="Initial password (min 8, opt)" value={teacherForm.password} onChange={(e) => setTeacherForm({ ...teacherForm, password: e.target.value })} className="h-10 px-3 text-sm sm:col-span-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowAddTeacher(false)} className="px-4 py-2 text-sm text-slate-600 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm bg-[#5146E5] text-white rounded-lg cursor-pointer">Save Faculty</button>
                </div>
              </form>
            </div>
          )}

          {passwordTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
              <form
                onSubmit={handleSetPassword}
                className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4"
              >
                <h3 className="font-display text-base font-bold">
                  Set Login Password — {passwordTarget.name}
                </h3>
                <input
                  required
                  minLength={8}
                  type="password"
                  placeholder="Enter new password (min 8 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setPasswordTarget(null)} className="px-4 py-2 text-sm text-slate-600 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm bg-[#5146E5] text-white rounded-lg cursor-pointer">Update Password</button>
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </PortalLayout>
  );
}
