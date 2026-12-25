import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { apiFetch, exportRowsToCsv, exportRowsToExcel, exportRowsToPdf } from '../lib/api';
import type { MetaResponse } from '../types/attendEase';

export function ReportsModule({ meta }: { meta: MetaResponse }) {
  const [reportType, setReportType] = useState<'student' | 'defaulter' | 'subject' | 'class'>('student');
  const [classId, setClassId] = useState<string>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [rows, setRows] = useState<Array<Record<string, string | number>>>([]);
  const [loading, setLoading] = useState(false);

  const loadReport = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: reportType });
      if (classId) qs.set('classId', classId);
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await apiFetch(`/api/reports/attendance?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setRows(data.rows || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [reportType, classId, fromDate, toDate]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const labelMap: Record<string, string> = {
    student: 'Student-Wise Attendance Report',
    defaulter: 'Defaulter List (Below 75%)',
    subject: 'Subject-Wise Attendance Report',
    class: 'Class-Wise Attendance Report',
  };

  const handleExportPdf = () => {
    exportRowsToPdf(
      labelMap[reportType],
      `Generated on ${new Date().toISOString().slice(0, 10)} · Records: ${rows.length}`,
      columns.map((c) => c.toUpperCase()),
      rows.map((r) => columns.map((c) => r[c] ?? '')),
      `attendease-${reportType}-report.pdf`
    );
  };

  return (
    <div className="space-y-6 animate-reveal">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
            {(
              [
                ['student', 'Student-Wise'],
                ['defaulter', 'Defaulters (<75%)'],
                ['subject', 'Subject-Wise'],
                ['class', 'Class-Wise'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setReportType(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  reportType === id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#5146E5] hover:bg-[#4338CA] text-white cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Export PDF
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={() =>
                exportRowsToExcel(`attendease-${reportType}.xlsx`, reportType, rows)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              Export Excel
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={() => exportRowsToCsv(`attendease-${reportType}.csv`, rows)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
          >
            <option value="">All Classes (FY, SY, TY)</option>
            {meta.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.shortCode} · {c.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            placeholder="From date"
            className="h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            placeholder="To date"
            className="h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Generating report...
            </div>
          ) : rows.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              No records match the selected filters.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-sm min-w-[680px]">
              <thead>
                <tr className="text-xs font-medium text-slate-500 border-b border-slate-100 dark:border-slate-800">
                  {columns.map((col) => (
                    <th key={col} className="py-3 px-4 capitalize">
                      {col.replace(/([A-Z])/g, ' $1')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {columns.map((col) => {
                      const val = row[col];
                      const isPct = col === 'percentage';
                      const isStatus = col === 'status';
                      return (
                        <td
                          key={col}
                          className={`py-3 px-4 ${
                            isPct || typeof val === 'number'
                              ? 'font-mono tabular-nums'
                              : ''
                          } ${
                            isStatus
                              ? val === 'Safe'
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : val === 'Warning'
                                ? 'text-amber-700 dark:text-amber-400 font-medium'
                                : 'text-rose-700 dark:text-rose-400 font-medium'
                              : ''
                          }`}
                        >
                          {isPct ? `${val}%` : String(val ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
