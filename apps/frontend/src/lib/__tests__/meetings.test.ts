import { expect, it } from 'vitest';
import { meetingsOnDay, meetingStatus, monthGrid, splitMeetings } from '../meetings';

const now = new Date(2026, 4, 10, 10, 0).getTime();
const at = (minutes: number) => ({ scheduledAt: new Date(now + minutes * 60_000).toISOString() });

it('tells upcoming, started and past meetings apart', () => {
  expect([1, 0, -89, -90].map((m) => meetingStatus(at(m).scheduledAt, now))).toEqual(['upcoming', 'started', 'started', 'past']);
});

it('puts the next meeting first and the latest past one first', () => {
  const [old, older, soon, later] = [at(-200), at(-500), at(10), at(300)];
  expect(splitMeetings([older, later, old, soon], now)).toEqual({ current: [soon, later], past: [old, older] });
});

it('starts the month on its real weekday with its real length', () => {
  const february = monthGrid(2026, 1); // 1 February 2026 is a Sunday
  expect(february.indexOf(1)).toBe(6);
  expect(february.at(-1)).toBe(28);
  expect(monthGrid(2024, 1).at(-1)).toBe(29);
});

it('matches the whole date, not just the day number', () => {
  expect(meetingsOnDay([at(0)], 2026, 4, 10)).toHaveLength(1);
  expect(meetingsOnDay([at(0)], 2026, 5, 10)).toHaveLength(0);
});
