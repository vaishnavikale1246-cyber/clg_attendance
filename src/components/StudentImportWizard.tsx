import { useEffect, useState, type ChangeEvent } from 'react';
import { Upload, FileSpreadsheet, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { MetaResponse } from '../types/attendEase';

interface ParsedImport {
  fileName: string;
  fileType: string;
  headers: string[];
  suggestedMapping: {
    fullName: string;
    prn: string;
    rollNumber: string;
    email: string;
    mobile: string;
  };
  totalRows: number;
  rows: Array<Record<string, string>>;
  existingPrns: string[];
  existingEmails: string[];
}

interface ImportHistoryItem {
  id: number;
  fileName: string;
  fileType: string;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  createdAt: string;
  classShortCode: string;
  uploadedByName: string | null;
}

export function StudentImportWizard({
  meta,
  onImported,
}: {
  meta: MetaResponse;
  onImported?: () => void;
}) {
  const { pushToast } = useAuth();
  const [classId, setClassId] = useState<number>(meta.classes[0]?.id ?? 0);
  const [divisionId, setDivisionId] = useState<number>(0);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [mapping, setMapping] = useState({
    fullName: '',
    prn: '',
    rollNumber: '',
    email: '',
    mobile: '',
  });
  const [uploading, setUploading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ImportHistoryItem[]>([]);

  const classDivs = meta.divisions.filter((d) => d.classId === classId);
  useEffect(() => {
    if (classDivs[0] && !classDivs.some((d) => d.id === divisionId)) {
      setDivisionId(classDivs[0].id);
    }
  }, [classId, classDivs, divisionId]);

  const fetchHistory = async () => {
    const res = await apiFetch('/api/imports/history');
    if (res.ok) {
      const data = await res.json();
      setHistory(data.imports || []);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Maximum upload size is 10 MB.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch('/api/imports/parse', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not parse uploaded file.');
      setParsed(data);
      setMapping(data.suggestedMapping);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const mappedPreview = parsed
    ? parsed.rows.map((r, i) => {
        const fullName = (r[mapping.fullName] ?? '').trim();
        const prn = (r[mapping.prn] ?? '').trim().toUpperCase();
        const rollNumber = (r[mapping.rollNumber] ?? '').trim();
        const email = (r[mapping.email] ?? '').trim().toLowerCase();
        const mobile = (r[mapping.mobile] ?? '').trim();
        const isDuplicate =
          parsed.existingPrns.includes(prn) || parsed.existingEmails.includes(email);
        const missing = !fullName || !prn || !rollNumber || !email;
        return { idx: i + 1, fullName, prn, rollNumber, email, mobile, isDuplicate, missing };
      })
    : [];

  const validRows = mappedPreview.filter((r) => !r.missing && !r.isDuplicate);

  const handleCommit = async () => {
    if (!parsed || validRows.length === 0) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/imports/commit', {
        method: 'POST',
        body: JSON.stringify({
          fileName: parsed.fileName,
          fileType: parsed.fileType,
          classId,
          divisionId,
          rows: validRows.map(({ fullName, prn, rollNumber, email, mobile }) => ({
            fullName,
            prn,
            rollNumber,
            email,
            mobile,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      pushToast(
        `Imported ${data.importedCount} students (${data.skippedCount} skipped).`,
        'success'
      );
      setParsed(null);
      await fetchHistory();
      onImported?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save imported students.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-reveal">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Target Class
            </label>
            <select
              value={classId}
              onChange={(e) => setClassId(Number(e.target.value))}
              className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {meta.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.shortCode} · {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Target Division
            </label>
            <select
              value={divisionId}
              onChange={(e) => setDivisionId(Number(e.target.value))}
              className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {classDivs.map((d) => (
                <option key={d.id} value={d.id}>
                  Division {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex flex-col items-center justify-center p-8 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50/70 dark:bg-slate-800/30 hover:border-[#5146E5] transition-colors cursor-pointer text-center">
          {uploading ? (
            <Loader2 className="w-8 h-8 text-[#5146E5] animate-spin mb-2" aria-hidden="true" />
          ) : (
            <Upload className="w-8 h-8 text-[#5146E5] mb-2" aria-hidden="true" />
          )}
          <span className="text-sm font-medium text-slate-900 dark:text-white">
            Upload Student List (CSV, Excel .xlsx/.xls, or text PDF)
          </span>
          <span className="text-xs text-slate-500 mt-1">
            Maximum file size 10 MB. You will review and map columns before anything is saved.
          </span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls,.pdf"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {parsed && (
          <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <FileSpreadsheet className="w-4 h-4 text-[#5146E5]" aria-hidden="true" />
                {parsed.fileName} · {parsed.totalRows} rows detected
              </div>
              <button
                type="button"
                onClick={() => setParsed(null)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Clear preview
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(
                [
                  ['fullName', 'Full Name *'],
                  ['prn', 'PRN *'],
                  ['rollNumber', 'Roll No *'],
                  ['email', 'Email *'],
                  ['mobile', 'Mobile'],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-xs text-slate-500 mb-1">{label}</label>
                  <select
                    value={mapping[field]}
                    onChange={(e) =>
                      setMapping((prev) => ({ ...prev, [field]: e.target.value }))
                    }
                    className="w-full h-9 px-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- Select column --</option>
                    {parsed.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl max-h-72">
              <table className="w-full text-left border-collapse text-xs min-w-[600px]">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">Name</th>
                    <th className="py-2 px-3">PRN</th>
                    <th className="py-2 px-3">Roll</th>
                    <th className="py-2 px-3">Email</th>
                    <th className="py-2 px-3">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {mappedPreview.map((r) => (
                    <tr key={r.idx}>
                      <td className="py-2 px-3 font-mono text-slate-400">{r.idx}</td>
                      <td className="py-2 px-3">{r.fullName || '—'}</td>
                      <td className="py-2 px-3 font-mono">{r.prn || '—'}</td>
                      <td className="py-2 px-3 font-mono">{r.rollNumber || '—'}</td>
                      <td className="py-2 px-3">{r.email || '—'}</td>
                      <td className="py-2 px-3">
                        {r.missing ? (
                          <span className="text-rose-600 font-medium">Missing fields</span>
                        ) : r.isDuplicate ? (
                          <span className="text-amber-600 font-medium">Duplicate</span>
                        ) : (
                          <span className="text-emerald-600 font-medium">Ready</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                <CheckCircle2 className="w-3.5 h-3.5 inline text-emerald-600 mr-1" />
                {validRows.length} valid new students ready to import. Duplicates and invalid rows are skipped.
              </p>
              <button
                type="button"
                disabled={committing || validRows.length === 0}
                onClick={handleCommit}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5146E5] hover:bg-[#4338CA] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {committing && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirm Import ({validRows.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Import History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Import Audit History
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[560px]">
            <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
              <tr>
                <th className="py-3 px-5">File</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4 text-right">Imported</th>
                <th className="py-3 px-4 text-right">Skipped</th>
                <th className="py-3 px-5 text-right">Uploaded By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                    No student imports recorded yet.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-3 px-5 font-medium text-slate-900 dark:text-white">
                      {h.fileName} <span className="text-xs font-mono text-slate-400">({h.fileType})</span>
                    </td>
                    <td className="py-3 px-4">{h.classShortCode}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-600">
                      {h.importedCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-600">
                      {h.skippedCount}
                    </td>
                    <td className="py-3 px-5 text-right text-xs text-slate-500">
                      {h.uploadedByName ?? 'Staff'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
