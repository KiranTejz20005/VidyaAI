import { expect, it } from 'vitest';
import { adminDashboardStats, attendanceSummary, formatPercent } from '../dashboard-stats';

it('does not report attendance before a register was taken', () => {
  expect(attendanceSummary({ attendanceTaken: false, presentToday: 0, absent: 30 })).toBe('Attendance not taken today');
  expect(attendanceSummary({ presentToday: 0, absent: 0 })).toBe('Attendance not taken today');
  expect(attendanceSummary({ attendanceTaken: true, presentToday: 28, absent: 2 })).toBe('28 present, 2 absent today');
});

it('separates a missing score from a zero', () => {
  expect([formatPercent(null), formatPercent(undefined), formatPercent(NaN), formatPercent(0)]).toEqual(['—', '—', '—', '0%']);
});

it('counts only assessments that really wait for approval', () => {
  const stats = adminDashboardStats({ assessmentsByStatus: { PENDING_APPROVAL: 3, PENDING: 9, PUBLISHED: 4 } });
  expect(stats).toMatchObject({ pendingApprovals: 3, publishedAssessments: 4, totalStudents: 0 });
  expect(adminDashboardStats(null).pendingApprovals).toBe(0);
});
