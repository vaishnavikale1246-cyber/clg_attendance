import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  CheckSquare,
  CalendarDays,
  Upload,
  ClipboardList,
  FileText,
  Loader2,
  ArrowLeft,
} from 'lucide-react';
import { PortalLayout, type NavItem } from '../layouts/PortalLayout';
import { MarkAttendanceModule } from '../components/MarkAttendanceModule';
import { StudentImportWizard } from '../components/StudentImportWizard';
import { LeavesModule } from '../components/LeavesModule';
import { ReportsModule } from '../components/ReportsModule';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { MetaResponse } from '../types/attendEase';

interface TeacherDashboardData {
  teacher: { id: number; employeeCode: string; designation: string; fullName: string; email: string };
  kpis: {
    assignedClasses: number;
    assignedSubjects: number;
    todaysLectures: number;
    sessionsConducted: number;
    pendingLeaves: number;
    totalStudents: number;
  };
  assignments: Array<{
    id: number;
    classId: number;
    subjectId: number;
    classShortCode: string;
    subjectCode: string;
    subjectName: string;
    subjectType: string;
  }>;
  todayDay: string;
  todaysLectures: Array<{
    id: number;
    startTime: string;
    endTime: string;
    room: string;
    classShortCode: string;
    subjectCode: string;
    subjectName: string;
  }>;
  timetable: Array<{
    id: number;
    dayOfWeek: string;
    startTime: string;
    endTime: string;
    room: string;
    classShortCode: string;
    subjectCode: string;
    subjectName: string;
  }>;
  recentSessions: Array<{
    id: number;
    sessionDate: string;
    periodLabel: string;
    classShortCode: string;
    subjectCode: string;
    present: number;
    late: number;
    absent: number;
    percentage: number;
  }>;
}

const TEACHER_NAV: NavItem[] = [
  { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'attendance', label: 'Mark Attendance', icon: <CheckSquare className="w-4 h-4" /> },
  { id: 'timetable', label: 'My Timetable', icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'imports', label: 'Upload Students', icon: <Upload className="w-4 h-4" /> },
  { id: 'leaves', label: 'Leave Approvals', icon: <ClipboardList className="w-4 h-4" /> },
  { id: 'reports', label: 'Reports', icon: <FileText className="w-4 h-4" /> },
];

export function TeacherPortal({
  isAdminPreview = false,
  onExitPreview,
}: {
  isAdminPreview?: boolean;
  onExitPreview?: () => void;
}) {
  const { liveRevision } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [data, setData] = useState<TeacherDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const [metaRes, dashRes] = await Promise.all([
        apiFetch('/api/meta'),
        apiFetch('/api/dashboard/teacher'),
      ]);
      if (metaRes.ok) setMeta(await metaRes.json());
      if (dashRes.ok) setData(await dashRes.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [liveRevision]);

  const activeLabel = TEACHER_NAV.find((n) => n.id === activeTab)?.label ?? 'Dashboard';

  const headerActions = isAdminPreview && onExitPreview ? (
    <button
      type="button"
      onClick={onExitPreview}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-medium cursor-pointer"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      Back to Admin
    </button>
  ) : undefined;

  return (
    <PortalLayout
      portalTitle="Faculty Portal"
      role="TEACHER"
      navItems={TEACHER_NAV}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      activeLabel={activeLabel}
      headerActions={headerActions}
    >
      {loading || !meta || !data ? (
        <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#5146E5]" />
          Loading faculty workspace...
        </div>
      ) : (
        <>
          {activeTab === 'overview' && (
            <div className="space-y-6 animate-reveal">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                {[
                  { label: 'Assigned Classes', value: data.kpis.assignedClasses },
                  { label: 'Assigned Subjects', value: data.kpis.assignedSubjects },
                  { label: `${data.todayDay} Lectures`, value: data.kpis.todaysLectures },
                  { label: 'Sessions Conducted', value: data.kpis.sessionsConducted },
                  { label: 'Pending Leaves', value: data.kpis.pendingLeaves },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5"
                  >
                    <p className="text-xs text-slate-500">{k.label}</p>
                    <p className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {k.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold">
                      {data.todayDay}&rsquo;s Lectures
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('attendance')}
                      className="text-xs font-medium text-[#5146E5] dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Mark attendance
                    </button>
                  </div>
                  {data.todaysLectures.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">
                      No lectures scheduled today.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {data.todaysLectures.map((l) => (
                        <div
                          key={l.id}
                          className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              {l.classShortCode} · {l.subjectName}
                            </p>
                            <p className="text-xs text-slate-500 font-mono mt-0.5">
                              {l.startTime}–{l.endTime} · {l.room}
                            </p>
                          </div>
                          <span className="text-xs font-mono text-[#5146E5] dark:text-indigo-400">
                            {l.subjectCode}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                    <h2 className="font-display text-base font-semibold">
                      Recent Attendance Sessions
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm min-w-[520px]">
                      <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Class / Subject</th>
                          <th className="py-3 px-4 text-right">P / L / A</th>
                          <th className="py-3 px-4 text-right">%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.recentSessions.map((s) => (
                          <tr key={s.id}>
                            <td className="py-3 px-4 font-mono text-xs">{s.sessionDate}</td>
                            <td className="py-3 px-4">
                              {s.classShortCode} · {s.subjectCode}{' '}
                              <span className="text-xs text-slate-400">({s.periodLabel})</span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                              <span className="text-emerald-600">{s.present}</span> /{' '}
                              <span className="text-amber-600">{s.late}</span> /{' '}
                              <span className="text-rose-600">{s.absent}</span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                              {s.percentage}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'attendance' && (
            <MarkAttendanceModule
              meta={meta}
              allowedClassIds={isAdminPreview ? undefined : Array.from(new Set(data.assignments.map((a) => a.classId)))}
              allowedSubjectIds={isAdminPreview ? undefined : data.assignments.map((a) => a.subjectId)}
              onSaved={loadData}
            />
          )}

          {activeTab === 'timetable' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto animate-reveal">
              <table className="w-full text-left text-sm min-w-[600px]">
                <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-5">Day</th>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Class</th>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-5">Room</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.timetable.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 px-5 font-medium">{t.dayOfWeek}</td>
                      <td className="py-3 px-4 font-mono">{t.startTime}–{t.endTime}</td>
                      <td className="py-3 px-4">{t.classShortCode}</td>
                      <td className="py-3 px-4">{t.subjectCode} · {t.subjectName}</td>
                      <td className="py-3 px-5">{t.room}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'imports' && <StudentImportWizard meta={meta} onImported={loadData} />}
          {activeTab === 'leaves' && <LeavesModule onReviewed={loadData} />}
          {activeTab === 'reports' && <ReportsModule meta={meta} />}
        </>
      )}
    </PortalLayout>
  );
}
