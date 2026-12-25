/**
 * Attendance calculation utilities used across dashboards, student portal, and reports.
 * Formula: Attendance % = (Present + Late*weight) / Total Conducted Sessions * 100
 * Consistent policy across AttendEase:
 * - Holidays are excluded automatically (never treated as absences).
 * - Late is counted as attended (present) for threshold compliance while explicitly
 *   broken out as a separate metric in every chart, table, and report.
 */
export function computeAttendancePercentage(
  presentCount: number,
  lateCount: number,
  totalSessions: number
): number {
  if (totalSessions <= 0) return 0;
  return Number((((presentCount + lateCount) / totalSessions) * 100).toFixed(1));
}

export function getAttendanceHealth(percentage: number): 'Safe' | 'Warning' | 'Critical' {
  if (percentage >= 75) return 'Safe';
  if (percentage >= 60) return 'Warning';
  return 'Critical';
}

/**
 * Returns the minimum number of consecutive future attended lectures required
 * to reach the 75% threshold: (attended + x) / (total + x) >= 0.75 => x >= 3*total - 4*attended
 */
export function classesNeededFor75(
  attended: number,
  total: number
): number {
  if (total <= 0) return 0;
  if ((attended / total) * 100 >= 75) return 0;
  const needed = Math.ceil(3 * total - 4 * attended);
  return Math.max(0, needed);
}
