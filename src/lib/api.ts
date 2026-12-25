import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from './firebase';

// In-memory JWT token strictly (never written to localStorage / sessionStorage)
let memoryToken: string | null = null;

export function setMemoryToken(token: string | null) {
  memoryToken = token;
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (memoryToken) return memoryToken;
  await auth.authStateReady();
  if (auth.currentUser) {
    return await auth.currentUser.getIdToken();
  }
  return null;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getActiveBearerToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export function exportRowsToExcel(
  filename: string,
  sheetName: string,
  rows: Array<Record<string, unknown>>
) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportRowsToCsv(
  filename: string,
  rows: Array<Record<string, unknown>>
) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportRowsToPdf(
  title: string,
  subtitle: string,
  columns: string[],
  rows: Array<Array<string | number>>,
  filename: string
) {
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFillColor(16, 26, 53); // Deep Navy #101A35
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text('AttendEase · Sharadabai Pawar College, Shardanagar', 14, 12);
  doc.setFontSize(9);
  doc.text('Department of B.Sc. Computer Science', 14, 19);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.text(title, 14, 38);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, 14, 44);

  autoTable(doc, {
    head: [columns],
    body: rows,
    startY: 50,
    styles: { fontSize: 8.5, cellPadding: 3 },
    headStyles: { fillColor: [81, 70, 229], textColor: 255 },
    alternateRowStyles: { fillColor: [246, 247, 251] },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
