/** Meetings have no stored end time, so one counts as started for this long. */
export const STARTED_WINDOW_MS = 90 * 60 * 1000;

export type MeetingStatus = 'upcoming' | 'started' | 'past';

export function meetingStatus(scheduledAt: string, now = Date.now()): MeetingStatus {
  const start = new Date(scheduledAt).getTime();
  if (start > now) return 'upcoming';
  return now - start < STARTED_WINDOW_MS ? 'started' : 'past';
}

/** Current meetings soonest first, past ones latest first. */
export function splitMeetings<T extends { scheduledAt: string }>(meetings: T[], now = Date.now()) {
  const time = (m: T) => new Date(m.scheduledAt).getTime();
  const isPast = (m: T) => meetingStatus(m.scheduledAt, now) === 'past';
  return {
    current: meetings.filter((m) => !isPast(m)).sort((a, b) => time(a) - time(b)),
    past: meetings.filter(isPast).sort((a, b) => time(b) - time(a)),
  };
}

/** Days of a month padded with nulls so the first column is Monday. */
export function monthGrid(year: number, month: number): (number | null)[] {
  const leading = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return [...Array<null>(leading).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
}

export function meetingsOnDay<T extends { scheduledAt: string }>(meetings: T[], year: number, month: number, day: number): T[] {
  return meetings.filter((m) => {
    const d = new Date(m.scheduledAt);
    return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
  });
}
