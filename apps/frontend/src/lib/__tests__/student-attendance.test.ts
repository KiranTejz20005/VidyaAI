import { expect, it } from 'vitest';
import { leaveStatus, statusByDay } from '../student-attendance';

it('uses the stored calendar date and keeps the most important status of a day', () => {
  const days = statusByDay([
    { date: '2026-05-04T00:00:00.000Z', status: 'PRESENT' },
    { date: '2026-05-04T00:00:00.000Z', status: 'ABSENT' },
    { date: '2026-05-04T00:00:00.000Z', status: 'LATE' },
    { date: '2026-05-09T00:00:00.000Z', status: 'PRESENT' },
  ]);
  expect([...days]).toEqual([['2026-05-04', 'ABSENT'], ['2026-05-09', 'PRESENT']]);
});

it('never shows a pending or rejected leave as approved', () => {
  expect(leaveStatus('PENDING').tone).toBe('pending');
  expect(leaveStatus('rejected')).toEqual({ label: 'Rejected', tone: 'error' });
  expect(leaveStatus('APPROVED').tone).toBe('success');
});
