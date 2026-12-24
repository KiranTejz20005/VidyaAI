import type { AttendanceStatus } from '@/lib/attendance';

/** When a day has several classes, the calendar shows the status that needs attention most. */
const PRIORITY: AttendanceStatus[] = ['ABSENT', 'LATE', 'EXCUSED', 'PRESENT'];

/**
 * Status per `YYYY-MM-DD`. Attendance dates are stored as midnight UTC, so the date part is used as it is:
 * converting to local time would move every record to the previous day west of Greenwich.
 */
export function statusByDay(records: readonly { date: string; status: AttendanceStatus }[]): Map<string, AttendanceStatus> {
  const days = new Map<string, AttendanceStatus>();
  for (const { date, status } of records) {
    const day = date.slice(0, 10);
    const known = days.get(day);
    if (!known || PRIORITY.indexOf(status) < PRIORITY.indexOf(known)) days.set(day, status);
  }
  return days;
}

export type LeaveTone = 'success' | 'error' | 'pending';

export function leaveStatus(status: string): { label: string; tone: LeaveTone } {
  const upper = status.toUpperCase();
  if (upper === 'APPROVED') return { label: 'Approved', tone: 'success' };
  if (upper === 'REJECTED') return { label: 'Rejected', tone: 'error' };
  return { label: 'Pending', tone: 'pending' };
}
