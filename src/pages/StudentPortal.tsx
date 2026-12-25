import { useEffect, useState, type FormEvent } from 'react';
import {
  LayoutDashboard,
  CalendarDays,
  ClipboardList,
  User,
  Loader2,
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { PortalLayout, type NavItem } from '../layouts/PortalLayout';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface StudentDashboardData {
  student: {
    id: number;
    fullName: string;
    prn: string;
    rollNumber: string;
    email: string;
    mobile: string | null;
    admissionDate: string | null;
    classShortCode: string;
    className: string;
    divisionName: string;
    academicYear: string;
    semesterLabel: string;
  };
  summary: {
    percentage: number;
    total: number;
    present: number;
    late: number;
    absent: number;
    health: 'Safe' | 'Warning' | 'Critical';
    classesNeededFor75: number;
  };
  subjectWise: Array<{
    subjectId: number;
    code: string;
    name: string;
    type: string;
    present: number;
    late: number;
    absent: number;
    total: number;
    percentage: number;
    health: string;
    classesNeeded: number;
  }>;
  monthly: Array<{ month: string; percentage: number; present: number; absent: number }>;
  records: Array<{
    id: number;
    status: 'PRESENT' | 'ABSENT' | 'LATE';
    sessionDate: string;
    periodLabel: string;
    subjectCode: string;
    subjectName: string;
  }>;
  holidays: Array<{ id: number; title: string; holidayDate: string; type: string }>;
  leaves: Array<{
    id: number;
    startDate: string;
    endDate: string;
    reason: string;
    description: string;
    status: string;
    teacherRemarks: string | null;
  }>;
}

const STUDENT_NAV: NavItem[] = [
  { id: 'overview', label: 'Attendance Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'calendar', label: 'Calendar & History', icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'leaves', label: 'Leave Applications', icon: <ClipboardList className="w-4 h-4" /> },
  { id: 'profile', label: 'My Profile', icon: <User className="w-4 h-4" /> },
];

export function StudentPortal({
  isAdminPreview = false,
  onExitPreview,
}: {
  isAdminPreview?: boolean;
  onExitPreview?: () => void;
}) {
  const { pushToast, liveRevision } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [mobileDraft, setMobileDraft] = useState('');

  const [leaveForm, setLeaveForm] = useState({
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: 'Medical Leave',
    description: '',
  });
  const [attachment, setAttachment] = useState<File | null>(null);
  const [submittingLeave, setSubmittingLeave] = useState(false);

  const loadData = async () => {
    try {
      const res = await apiFetch('/api/dashboard/student');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load student attendance.');
      setData(json);
      setMobileDraft(json.student?.mobile ?? '');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [liveRevision]);

  const handleApplyLeave = async (e: FormEvent) => {
    e.preventDefault();
    if (isAdminPreview) {
      pushToast('Leave submission is disabled in Admin preview mode.', 'info');
      return;
    }
    setSubmittingLeave(true);
    try {
      const formData = new FormData();
      formData.append('startDate', leaveForm.startDate);
      formData.append('endDate', leaveForm.endDate);
      formData.append('reason', leaveForm.reason);
      formData.append('description', leaveForm.description);
      if (attachment) formData.append('attachment', attachment);
      const res = await apiFetch('/api/leaves', { method: 'POST', body: formData });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not submit leave request.');
      pushToast('Leave application submitted.', 'success');
      setLeaveForm({ ...leaveForm, description: '' });
      setAttachment(null);
      loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Submission failed.', 'error');
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleSaveMobile = async (e: FormEvent) => {
    e.preventDefault();
    if (isAdminPreview) return;
    const res = await apiFetch('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ mobile: mobileDraft.trim() || null }),
    });
    if (res.ok) {
      pushToast('Contact number updated.', 'success');
      loadData();
    } else {
      pushToast('Unable to update profile.', 'error');
    }
  };

  const activeLabel = STUDENT_NAV.find((n) => n.id === activeTab)?.label ?? 'Attendance Overview';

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

  // Build December 2026 calendar cells
  const calendarDays = Array.from({ length: 31 }, (_, i) => {
    const day = String(i + 1).padStart(2, '0');
    const dateStr = `2026-12-${day}`;
    const dayRecs = data?.records.filter((r) => r.sessionDate === dateStr) ?? [];
    const holiday = data?.holidays.find((h) => h.holidayDate === dateStr);
    const hasAbsent = dayRecs.some((r) => r.status === 'ABSENT');
    const hasLate = dayRecs.some((r) => r.status === 'LATE');
    const hasPresent = dayRecs.some((r) => r.status === 'PRESENT');
    return { day: i + 1, dateStr, dayRecs, holiday, hasAbsent, hasLate, hasPresent };
  });

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const pct = data?.summary.percentage ?? 0;
  const strokeOffset = circumference - (Math.min(100, pct) / 100) * circumference;
  const ringColor =
    data?.summary.health === 'Safe'
      ? '#059669'
      : data?.summary.health === 'Warning'
      ? '#D97706'
      : '#E11D48';

  return (
    <PortalLayout
      portalTitle="Student Portal"
      role="STUDENT"
      navItems={STUDENT_NAV}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      activeLabel={activeLabel}
      headerActions={headerActions}
    >
      {loading ? (
        <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#5146E5]" />
          Loading your attendance...
        </div>
      ) : error || !data ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-600 dark:text-slate-300">
          {error || 'No student record found.'}
        </div>
      ) : (
        <>
          {activeTab === 'overview' && (
            <div className="space-y-6 animate-reveal">
              {/* Top Status Hero */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-4 flex items-center justify-center">
                  <div className="relative w-36 h-36 flex items-center justify-center">
                    <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140">
                      <circle cx="70" cy="70" r={radius} fill="none" stroke="currentColor" strokeWidth="10" className="text-slate-100 dark:text-slate-800" />
                      <circle
                        cx="70"
                        cy="70"
                        r={radius}
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={strokeOffset}
                        className="transition-all duration-700"
                      />
                    </svg>
                    <div className="absolute text-center">
                      <p className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {data.summary.percentage}%
                      </p>
                      <p
                        className={`text-xs font-semibold ${
                          data.summary.health === 'Safe'
                            ? 'text-emerald-600'
                            : data.summary.health === 'Warning'
                            ? 'text-amber-600'
                            : 'text-rose-600'
                        }`}
                      >
                        {data.summary.health}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-8 space-y-4">
                  <div>
                    <p className="text-xs font-mono text-slate-500">
                      {data.student.classShortCode} · Division {data.student.divisionName} · Roll {data.student.rollNumber} · {data.student.prn}
                    </p>
                    <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
                      {data.student.fullName}
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: 'Total Lectures', value: data.summary.total, cls: '' },
                      { label: 'Present', value: data.summary.present, cls: 'text-emerald-600' },
                      { label: 'Late', value: data.summary.late, cls: 'text-amber-600' },
                      { label: 'Absent', value: data.summary.absent, cls: 'text-rose-600' },
                    ].map((s) => (
                      <div key={s.label} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                        <p className="text-xs text-slate-500">{s.label}</p>
                        <p className={`text-xl font-mono font-bold tabular-nums mt-0.5 ${s.cls}`}>
                          {s.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  {data.summary.health === 'Safe' ? (
                    <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>You meet the 75% attendance requirement. Keep it up!</span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        <strong>Attendance Warning ({data.summary.health}):</strong> Attend the next{' '}
                        <span className="font-mono font-semibold">{data.summary.classesNeededFor75}</span>{' '}
                        consecutive lectures to reach 75%.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <h3 className="font-display text-base font-semibold">Subject-Wise Attendance</h3>
                  <div className="space-y-4">
                    {data.subjectWise.map((sub) => (
                      <div key={sub.subjectId} className="space-y-1.5">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {sub.code} · {sub.name}
                          </span>
                          <span className="font-mono text-xs tabular-nums">
                            {sub.percentage}% ({sub.present + sub.late}/{sub.total})
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              sub.health === 'Safe'
                                ? 'bg-emerald-600'
                                : sub.health === 'Warning'
                                ? 'bg-amber-500'
                                : 'bg-rose-600'
                            }`}
                            style={{ width: `${Math.min(100, sub.percentage)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                  <h3 className="font-display text-base font-semibold mb-4">Monthly Attendance</h3>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.monthly}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(val: unknown) => [`${val}%`, 'Attendance']} />
                        <Bar dataKey="percentage" fill="#5146E5" radius={[8, 8, 0, 0]} maxBarSize={48} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'calendar' && (
            <div className="space-y-6 animate-reveal">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold">December 2026 Attendance Calendar</h2>
                  <span className="text-xs text-slate-500">Green Present · Amber Late · Red Absent · Grey Holiday</span>
                </div>
                <div className="grid grid-cols-7 gap-2">
                  {calendarDays.map((cell) => {
                    const cls = cell.holiday
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      : cell.hasAbsent
                      ? 'bg-rose-600 text-white'
                      : cell.hasLate
                      ? 'bg-amber-500 text-white'
                      : cell.hasPresent
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-800/40 text-slate-500';
                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        onClick={() => setSelectedDate(cell.dateStr)}
                        className={`aspect-square rounded-xl flex flex-col items-center justify-center font-mono text-xs font-semibold cursor-pointer transition-transform hover:scale-105 ${cls} ${
                          selectedDate === cell.dateStr ? 'ring-2 ring-[#5146E5] ring-offset-2' : ''
                        }`}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
                {selectedDate && (
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
                    <p className="font-semibold font-mono mb-2">{selectedDate}</p>
                    {data.holidays.find((h) => h.holidayDate === selectedDate) && (
                      <p className="text-xs text-slate-500 mb-2">
                        Holiday/Event: {data.holidays.find((h) => h.holidayDate === selectedDate)?.title}
                      </p>
                    )}
                    {data.records.filter((r) => r.sessionDate === selectedDate).length === 0 ? (
                      <p className="text-xs text-slate-500">No conducted lectures on this date.</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs">
                        {data.records
                          .filter((r) => r.sessionDate === selectedDate)
                          .map((r) => (
                            <li key={r.id} className="flex justify-between">
                              <span>{r.subjectCode} · {r.subjectName} ({r.periodLabel})</span>
                              <span className="font-semibold">{r.status}</span>
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-sm min-w-[540px]">
                  <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Period</th>
                      <th className="py-3 px-4">Subject</th>
                      <th className="py-3 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.records.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 px-4 font-mono text-xs">{r.sessionDate}</td>
                        <td className="py-2.5 px-4 text-xs text-slate-500">{r.periodLabel}</td>
                        <td className="py-2.5 px-4">{r.subjectCode} · {r.subjectName}</td>
                        <td className={`py-2.5 px-4 text-right font-semibold text-xs ${
                          r.status === 'PRESENT' ? 'text-emerald-600' : r.status === 'LATE' ? 'text-amber-600' : 'text-rose-600'
                        }`}>
                          {r.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'leaves' && (
            <div className="space-y-6 animate-reveal">
              <form
                onSubmit={handleApplyLeave}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
              >
                <h2 className="font-display text-base font-semibold">Apply for Leave</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input required type="date" value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className="h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <input required type="date" value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className="h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
                  <select value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg">
                    <option>Medical Leave</option>
                    <option>Family Function</option>
                    <option>Sports Event</option>
                    <option>Academic Workshop</option>
                    <option>Personal</option>
                  </select>
                </div>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={leaveForm.description}
                  onChange={(e) => setLeaveForm({ ...leaveForm, description: e.target.value })}
                  placeholder="Briefly describe the reason for leave..."
                  className="w-full p-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    onChange={(e) => setAttachment(e.target.files?.[0] ?? null)}
                    className="text-xs text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={submittingLeave}
                    className="px-4 py-2 rounded-lg bg-[#5146E5] hover:bg-[#4338CA] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
                  >
                    Submit Leave Request
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {data.leaves.map((lv) => (
                  <div
                    key={lv.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5"
                  >
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-sm">{lv.reason}</p>
                      <span className={`text-xs font-semibold ${
                        lv.status === 'APPROVED' ? 'text-emerald-600' : lv.status === 'REJECTED' ? 'text-rose-600' : 'text-amber-600'
                      }`}>
                        {lv.status}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">{lv.startDate} to {lv.endDate}</p>
                    <p className="text-sm text-slate-700 dark:text-slate-300 mt-2">{lv.description}</p>
                    {lv.teacherRemarks && (
                      <p className="text-xs text-slate-500 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        Remarks: {lv.teacherRemarks}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'profile' && (
            <form
              onSubmit={handleSaveMobile}
              className="max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 animate-reveal"
            >
              <h2 className="font-display text-lg font-bold">Student Profile</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div><dt className="text-xs text-slate-500">Name</dt><dd className="font-medium mt-0.5">{data.student.fullName}</dd></div>
                <div><dt className="text-xs text-slate-500">PRN</dt><dd className="font-mono mt-0.5">{data.student.prn}</dd></div>
                <div><dt className="text-xs text-slate-500">Roll Number</dt><dd className="font-mono mt-0.5">{data.student.rollNumber}</dd></div>
                <div><dt className="text-xs text-slate-500">Class</dt><dd className="mt-0.5">{data.student.className} ({data.student.divisionName})</dd></div>
                <div><dt className="text-xs text-slate-500">Academic Year</dt><dd className="mt-0.5">{data.student.academicYear} · {data.student.semesterLabel}</dd></div>
                <div><dt className="text-xs text-slate-500">Email</dt><dd className="mt-0.5 break-all">{data.student.email}</dd></div>
              </dl>
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Mobile Number (editable)
                </label>
                <div className="flex gap-2">
                  <input
                    value={mobileDraft}
                    onChange={(e) => setMobileDraft(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="flex-1 h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 h-10 rounded-lg bg-[#5146E5] text-white text-sm font-medium cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>
            </form>
          )}
        </>
      )}
    </PortalLayout>
  );
}
