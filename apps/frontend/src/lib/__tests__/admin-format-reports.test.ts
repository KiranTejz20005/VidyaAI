import { describe, expect, it } from 'vitest';
import { assessmentStatusRows, countLastDay, greeting, toCsv } from '../admin-format';

describe('toCsv', () => {
  it('quotes separators and quotes, and stops names from running as formulas', () => {
    const csv = toCsv([['Name', 'Users'], ['North, "Main"', 3], ['=HYPERLINK("x")', -2], [null, undefined]]);
    expect(csv.split('\r\n')).toEqual(['Name,Users', '"North, ""Main""",3', `"'=HYPERLINK(""x"")",-2`, ',']);
  });
});

describe('countLastDay', () => {
  it('counts only entries from the 24 hours before now', () => {
    const now = Date.parse('2026-03-02T12:00:00Z');
    const times = ['2026-03-02T11:59:00Z', '2026-03-01T12:00:00Z', '2026-03-01T11:59:59Z', '2026-03-02T12:01:00Z', 'not a date'];
    expect(countLastDay(times.map((createdAt) => ({ createdAt })), now)).toBe(2);
  });
});

describe('greeting', () => {
  it('follows the time of day', () => {
    expect([0, 11, 12, 16, 17, 23].map(greeting)).toEqual([
      'Good morning', 'Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good evening',
    ]);
  });
});

describe('assessmentStatusRows', () => {
  it('does not count the added PENDING total twice', () => {
    const rows = assessmentStatusRows({ DRAFT: 1, PENDING_APPROVAL: 2, COMPLETED: 3, PENDING: 5 });
    expect(rows.map((r) => [r.status, r.count])).toEqual([['COMPLETED', 3], ['PENDING_APPROVAL', 2], ['DRAFT', 1]]);
  });

  it('keeps assessments that really are pending', () => {
    expect(assessmentStatusRows({ COMPLETED: 1, PENDING: 4 }).find((r) => r.status === 'PENDING')?.count).toBe(3);
    expect(assessmentStatusRows(undefined)).toEqual([]);
  });
});
