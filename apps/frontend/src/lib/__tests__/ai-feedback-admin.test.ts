import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ api: {} }));

import {
  compactParams,
  describeSync,
  EMPTY_FILTERS,
  formatAverageRating,
  formatPercent,
  lowRatedParams,
  parseSyncResult,
  promptRowLabel,
  sortWorstFirst,
  summaryParams,
  targetTypeLabel,
  toIsoRange,
  trendChartData,
  truncate,
} from '../ai-feedback-admin';

describe('params', () => {
  it('compactParams drops blank values', () => {
    expect(compactParams({ a: '', b: '  ', c: 'x ', d: 0, e: undefined })).toEqual({ c: 'x', d: 0 });
  });
  it('toIsoRange makes `to` inclusive end of day', () => {
    expect(toIsoRange({ from: '2026-01-01', to: '2026-01-31' })).toEqual({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-31T23:59:59.999Z',
    });
    expect(toIsoRange({ from: '', to: 'garbage' })).toEqual({ from: undefined, to: undefined });
  });
  it('summaryParams only carries window and targetType', () => {
    expect(summaryParams({ ...EMPTY_FILTERS, targetType: 'lesson_plan', tag: 'x' })).toEqual({
      targetType: 'lesson_plan',
    });
  });
  it('lowRatedParams includes paging and filters', () => {
    expect(lowRatedParams({ ...EMPTY_FILTERS, tag: 'Inaccurate', hasComment: 'true' }, 2)).toEqual({
      tag: 'Inaccurate',
      hasComment: 'true',
      page: 2,
      limit: 20,
    });
  });
});

describe('formatting', () => {
  it('formats rating and percent', () => {
    expect(formatAverageRating(0.5)).toBe('+0.50');
    expect(formatAverageRating(-0.25)).toBe('-0.25');
    expect(formatAverageRating(null)).toBe('—');
    expect(formatPercent(0.755)).toBe('75.5%');
    expect(formatPercent(undefined)).toBe('—');
  });
  it('labels', () => {
    expect(targetTypeLabel('tutor_message')).toBe('Tutor message');
    expect(promptRowLabel({ promptTemplateId: null, promptVersionId: null })).toBe('Unattributed');
    expect(promptRowLabel({ promptTemplateId: 'abcdef123456', promptVersionId: '98765432xx' })).toBe(
      'abcdef12 / v 98765432'
    );
  });
  it('truncate', () => {
    expect(truncate(null)).toBe('');
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
  });
});

describe('data shaping', () => {
  const row = (rate: number, total: number) => ({ total, positive: 0, negative: 0, positiveRate: rate });
  it('sortWorstFirst orders by rate then volume without mutating', () => {
    const input = [row(0.9, 5), row(0.2, 3), row(0.2, 10)];
    const out = sortWorstFirst(input);
    expect(out.map((r) => [r.positiveRate, r.total])).toEqual([
      [0.2, 10],
      [0.2, 3],
      [0.9, 5],
    ]);
    expect(input[0].positiveRate).toBe(0.9);
  });
  it('trendChartData computes daily rate', () => {
    expect(
      trendChartData([
        { date: '2026-03-04', total: 4, positive: 3, negative: 1 },
        { date: '2026-03-05', total: 0, positive: 0, negative: 0 },
      ])
    ).toEqual([
      { date: '2026-03-04', label: '03-04', positive: 3, negative: 1, positiveRate: 75 },
      { date: '2026-03-05', label: '03-05', positive: 0, negative: 0, positiveRate: 0 },
    ]);
  });
  it('parseSyncResult is defensive and describeSync pluralises', () => {
    expect(parseSyncResult({ created: 2, skipped: 'x' })).toEqual({ created: 2, skipped: 0 });
    expect(parseSyncResult(null)).toEqual({ created: 0, skipped: 0 });
    expect(describeSync({ created: 1, skipped: 3 })).toBe('1 regression case created, 3 skipped.');
    expect(describeSync({ created: 2, skipped: 0 })).toBe('2 regression cases created, 0 skipped.');
  });
});
