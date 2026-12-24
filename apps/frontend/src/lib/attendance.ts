export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface RegisterStudent {
  id: string;
  name: string;
  rollNo: string;
  /** null until the pupil has been marked. */
  status: AttendanceStatus | null;
}

export function localDateString(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, '0')}`;
}

export type DayState = 'past' | 'today' | 'future';

/** YYYY-MM-DD strings sort by date, so no timezone conversion is involved. */
export function dayState(date: string, today = localDateString()): DayState {
  if (date === today) return 'today';
  return date < today ? 'past' : 'future';
}

export interface RegisterSummary {
  total: number;
  unmarked: number;
  counts: Record<AttendanceStatus, number>;
  /** Percentage of marked pupils who attended, or null when nobody is marked. Late and excused count as attended. */
  rate: number | null;
}

export function summarizeRegister(students: ReadonlyArray<Pick<RegisterStudent, 'status'>>): RegisterSummary {
  const counts: Record<AttendanceStatus, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
  for (const { status } of students) if (status) counts[status] += 1;
  const marked = counts.PRESENT + counts.ABSENT + counts.LATE + counts.EXCUSED;
  return {
    total: students.length,
    unmarked: students.length - marked,
    counts,
    rate: marked === 0 ? null : Math.round(((marked - counts.ABSENT) / marked) * 100),
  };
}
