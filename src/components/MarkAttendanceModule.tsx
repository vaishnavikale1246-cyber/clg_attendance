import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Save,
  AlertCircle,
  Loader2,
  CalendarX2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { MetaResponse } from '../types/attendEase';

interface RosterStudent {
  id: number;
  fullName: string;
  prn: string;
  rollNumber: string;
  email: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE';
  remarks: string;
}

interface MarkAttendanceModuleProps {
  meta: MetaResponse;
  allowedClassIds?: number[];
  allowedSubjectIds?: number[];
  onSaved?: () => void;
}

const PERIOD_OPTIONS = [
  'Period 1',
  'Period 2',
  'Period 3',
  'Period 4',
  'Lab 1',
  'Lab 2',
];

export function MarkAttendanceModule({
  meta,
  allowedClassIds,
  allowedSubjectIds,
  onSaved,
}: MarkAttendanceModuleProps) {
  const { pushToast } = useAuth();
  const availableClasses = allowedClassIds
    ? meta.classes.filter((c) => allowedClassIds.includes(c.id))
    : meta.classes;

  const [classId, setClassId] = useState<number>(availableClasses[0]?.id ?? meta.classes[0]?.id ?? 0);
  const [divisionId, setDivisionId] = useState<number>(0);
  const [subjectId, setSubjectId] = useState<number>(0);
  const [sessionDate, setSessionDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [periodLabel, setPeriodLabel] = useState('Period 1');
  const [topicCovered, setTopicCovered] = useState('');

  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [holidayInfo, setHolidayInfo] = useState<{ title: string; type: string } | null>(null);
  const [existingSessionId, setExistingSessionId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PRESENT' | 'ABSENT' | 'LATE'>('ALL');

  const classDivisions = meta.divisions.filter((d) => d.classId === classId);
  const classSubjects = meta.subjects.filter(
    (s) =>
      s.classId === classId &&
      (!allowedSubjectIds || allowedSubjectIds.includes(s.id))
  );

  useEffect(() => {
    if (classDivisions[0] && !classDivisions.some((d) => d.id === divisionId)) {
      setDivisionId(classDivisions[0].id);
    }
  }, [classId, classDivisions, divisionId]);

  useEffect(() => {
    if (classSubjects[0] && !classSubjects.some((s) => s.id === subjectId)) {
      setSubjectId(classSubjects[0].id);
    }
  }, [classId, classSubjects, subjectId]);

  const loadRoster = async () => {
    if (!classId || !divisionId || !subjectId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        classId: String(classId),
        divisionId: String(divisionId),
        subjectId: String(subjectId),
        sessionDate,
        periodLabel,
      });
      const res = await apiFetch(`/api/attendance/roster?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load class roster.');
      }
      setRoster(data.students || []);
      setHolidayInfo(data.holiday || null);
      setExistingSessionId(data.existingSession?.id ?? null);
      setTopicCovered(data.existingSession?.topicCovered ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch roster.');
      setRoster([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRoster();
  }, [classId, divisionId, subjectId, sessionDate, periodLabel]);

  const updateStudentStatus = (
    studentId: number,
    status: 'PRESENT' | 'ABSENT' | 'LATE'
  ) => {
    setRoster((prev) =>
      prev.map((st) => (st.id === studentId ? { ...st, status } : st))
    );
  };

  const markAll = (status: 'PRESENT' | 'ABSENT') => {
    setRoster((prev) => prev.map((st) => ({ ...st, status })));
  };

  const handleSave = async () => {
    setConfirmOpen(false);
    setSaving(true);
    setError(null);
    try {
      const selectedSub = meta.subjects.find((s) => s.id === subjectId);
      if (existingSessionId) {
        const res = await apiFetch(`/api/attendance/sessions/${existingSessionId}`, {
          method: 'PUT',
          body: JSON.stringify({
            topicCovered: topicCovered.trim(),
            records: roster.map((r) => ({
              studentId: r.id,
              status: r.status,
              remarks: r.remarks || undefined,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update attendance.');
        pushToast(`Attendance updated (${data.changedCount} changes recorded).`, 'success');
      } else {
        const res = await apiFetch('/api/attendance/sessions', {
          method: 'POST',
          body: JSON.stringify({
            classId,
            divisionId,
            subjectId,
            sessionDate,
            periodLabel,
            sessionType: selectedSub?.type ?? 'THEORY',
            topicCovered: topicCovered.trim(),
            records: roster.map((r) => ({
              studentId: r.id,
              status: r.status,
              remarks: r.remarks || undefined,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save attendance.');
        pushToast(`Attendance saved (${data.stats.percentage}% present).`, 'success');
        setExistingSessionId(data.session.id);
      }
      onSaved?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not submit attendance.';
      setError(msg);
      pushToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const presentCount = roster.filter((r) => r.status === 'PRESENT').length;
  const absentCount = roster.filter((r) => r.status === 'ABSENT').length;
  const lateCount = roster.filter((r) => r.status === 'LATE').length;
  const totalCount = roster.length;
  const livePct =
    totalCount > 0 ? Math.round(((presentCount + lateCount) / totalCount) * 1000) / 10 : 0;

  const filteredRoster = roster.filter((r) => {
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.fullName.toLowerCase().includes(q) ||
      r.prn.toLowerCase().includes(q) ||
      r.rollNumber.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 animate-reveal">
      {/* Selection Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Class
          </label>
          <select
            value={classId}
            onChange={(e) => setClassId(Number(e.target.value))}
            className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
          >
            {availableClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.shortCode} · {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Division
          </label>
          <select
            value={divisionId}
            onChange={(e) => setDivisionId(Number(e.target.value))}
            className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
          >
            {classDivisions.map((d) => (
              <option key={d.id} value={d.id}>
                Division {d.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Subject
          </label>
          <select
            value={subjectId}
            onChange={(e) => setSubjectId(Number(e.target.value))}
            className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
          >
            {classSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Lecture Date
          </label>
          <input
            type="date"
            value={sessionDate}
            onChange={(e) => setSessionDate(e.target.value)}
            className="w-full h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Period / Session
          </label>
          <select
            value={periodLabel}
            onChange={(e) => setPeriodLabel(e.target.value)}
            className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
          >
            {PERIOD_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      {holidayInfo && holidayInfo.type === 'Holiday' && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200">
          <CalendarX2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Holiday Scheduled: {holidayInfo.title}</p>
            <p className="text-xs mt-0.5 opacity-90">
              Holidays are automatically excluded from attendance calculations. Choose another instructional date.
            </p>
          </div>
        </div>
      )}

      {existingSessionId && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Editing existing attendance session (#{existingSessionId}). Every change is logged with before/after audit history.
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-800 dark:text-rose-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total Students', value: totalCount, cls: 'text-slate-900 dark:text-white' },
          { label: 'Present', value: presentCount, cls: 'text-emerald-700 dark:text-emerald-400' },
          { label: 'Absent', value: absentCount, cls: 'text-rose-700 dark:text-rose-400' },
          { label: 'Late', value: lateCount, cls: 'text-amber-700 dark:text-amber-400' },
          { label: 'Percentage', value: `${livePct}%`, cls: 'text-[#5146E5] dark:text-indigo-400' },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
            <p className={`mt-1 text-2xl font-mono font-bold tabular-nums ${item.cls}`}>
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Roster Toolbar & List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => markAll('PRESENT')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
            >
              Mark All Present
            </button>
            <button
              type="button"
              onClick={() => markAll('ABSENT')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 transition-colors cursor-pointer"
            >
              Mark All Absent
            </button>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['ALL', 'PRESENT', 'ABSENT', 'LATE'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st[0] + st.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, roll, or PRN..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              Loading student roster...
            </div>
          ) : filteredRoster.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              No students found for this selection.
            </div>
          ) : (
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <th className="py-3 px-4">Roll</th>
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-4">PRN</th>
                  <th className="py-3 px-4 text-right">Attendance Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredRoster.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                      {st.rollNumber}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                      {st.fullName}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {st.prn}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {(
                          [
                            {
                              id: 'PRESENT',
                              label: 'Present',
                              active: 'bg-emerald-600 text-white border-emerald-600',
                              icon: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />,
                            },
                            {
                              id: 'LATE',
                              label: 'Late',
                              active: 'bg-amber-500 text-white border-amber-500',
                              icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" />,
                            },
                            {
                              id: 'ABSENT',
                              label: 'Absent',
                              active: 'bg-rose-600 text-white border-rose-600',
                              icon: <XCircle className="w-3.5 h-3.5" aria-hidden="true" />,
                            },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateStudentStatus(st.id, opt.id)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                              st.status === opt.id
                                ? opt.active
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                            }`}
                          >
                            {opt.icon}
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Topic & Submit */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <input
            type="text"
            value={topicCovered}
            onChange={(e) => setTopicCovered(e.target.value)}
            placeholder="Topic covered in this lecture (optional)..."
            className="flex-1 h-10 px-3.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
          />
          <button
            type="button"
            disabled={saving || roster.length === 0 || (holidayInfo?.type === 'Holiday')}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#5146E5] hover:bg-[#4338CA] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-4 h-4" aria-hidden="true" />
            )}
            {existingSessionId ? 'Save Changes' : 'Submit Attendance'}
          </button>
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4 shadow-xl animate-reveal">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Confirm Attendance Submission
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {sessionDate} · {periodLabel} —{' '}
              <span className="font-mono font-semibold text-emerald-600">{presentCount} Present</span>,{' '}
              <span className="font-mono font-semibold text-amber-600">{lateCount} Late</span>,{' '}
              <span className="font-mono font-semibold text-rose-600">{absentCount} Absent</span>{' '}
              ({livePct}% attendance).
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="px-4 py-2 text-sm font-medium text-white bg-[#5146E5] hover:bg-[#4338CA] rounded-lg cursor-pointer"
              >
                Confirm &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
