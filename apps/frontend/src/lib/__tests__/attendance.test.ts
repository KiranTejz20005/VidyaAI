import { describe, expect, it } from 'vitest';
import { dayState, localDateString, summarizeRegister } from '../attendance';

describe('attendance register', () => {
  it('uses the local calendar date, not the UTC one', () => {
    expect(localDateString(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05');
    expect(localDateString(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('tells past, today and future apart', () => {
    expect(dayState('2026-01-04', '2026-01-05')).toBe('past');
    expect(dayState('2026-01-05', '2026-01-05')).toBe('today');
    expect(dayState('2026-02-01', '2026-01-05')).toBe('future');
  });

  it('counts late and excused as attended and ignores unmarked pupils', () => {
    const summary = summarizeRegister([
      { status: 'PRESENT' }, { status: 'LATE' }, { status: 'EXCUSED' }, { status: 'ABSENT' }, { status: null },
    ]);
    expect(summary).toMatchObject({ total: 5, unmarked: 1, rate: 75 });
  });

  it('has no rate before anyone is marked', () => {
    expect(summarizeRegister([{ status: null }]).rate).toBeNull();
    expect(summarizeRegister([]).rate).toBeNull();
  });
});
