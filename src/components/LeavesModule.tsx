import { useEffect, useState } from 'react';
import { Check, X, Loader2, Paperclip } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface LeaveRow {
  id: number;
  startDate: string;
  endDate: string;
  reason: string;
  description: string;
  attachmentName: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  teacherRemarks: string | null;
  studentName: string;
  prn: string;
  rollNumber: string;
  classShortCode: string;
  createdAt: string;
}

export function LeavesModule({ onReviewed }: { onReviewed?: () => void }) {
  const { pushToast, liveRevision } = useAuth();
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [remarksMap, setRemarksMap] = useState<Record<number, string>>({});
  const [submittingId, setSubmittingId] = useState<number | null>(null);

  const loadLeaves = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/leaves');
      if (res.ok) {
        const data = await res.json();
        setLeaves(data.leaves || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLeaves();
  }, [liveRevision]);

  const handleReview = async (id: number, status: 'APPROVED' | 'REJECTED') => {
    setSubmittingId(id);
    try {
      const res = await apiFetch(`/api/leaves/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          teacherRemarks: remarksMap[id] ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update leave status.');
      pushToast(`Leave application ${status.toLowerCase()}.`, 'success');
      await loadLeaves();
      onReviewed?.();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setSubmittingId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading leave applications...
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-reveal">
      {leaves.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-sm text-slate-500">
          No leave applications found.
        </div>
      ) : (
        leaves.map((lv) => (
          <article
            key={lv.id}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lv.classShortCode} · Roll {lv.rollNumber} · {lv.prn}
                </p>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mt-0.5">
                  {lv.studentName} — {lv.reason}
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {lv.startDate} to {lv.endDate}
                </p>
              </div>
              <span
                className={`text-xs font-semibold ${
                  lv.status === 'APPROVED'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : lv.status === 'REJECTED'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {lv.status}
              </span>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {lv.description}
            </p>

            {lv.attachmentName && (
              <p className="inline-flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400">
                <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                {lv.attachmentName}
              </p>
            )}

            {lv.status === 'PENDING' ? (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <input
                  type="text"
                  value={remarksMap[lv.id] ?? ''}
                  onChange={(e) =>
                    setRemarksMap((prev) => ({ ...prev, [lv.id]: e.target.value }))
                  }
                  placeholder="Optional remarks for student..."
                  className="flex-1 h-9 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-[#5146E5]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submittingId === lv.id}
                    onClick={() => handleReview(lv.id, 'APPROVED')}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={submittingId === lv.id}
                    onClick={() => handleReview(lv.id, 'REJECTED')}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ) : (
              lv.teacherRemarks && (
                <p className="text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                  Remarks: {lv.teacherRemarks}
                </p>
              )
            )}
          </article>
        ))
      )}
    </div>
  );
}
