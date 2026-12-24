import { expect, it } from 'vitest';
import { greeting, inDays, insightText } from '../student-dashboard';

it('greets by the time of day', () => {
  expect(greeting(new Date(2026, 0, 1, 8))).toBe('Good morning');
  expect(greeting(new Date(2026, 0, 1, 12))).toBe('Good afternoon');
  expect(greeting(new Date(2026, 0, 1, 17))).toBe('Good evening');
});

it('words a number of days', () => {
  expect([0, 1, 4].map(inDays)).toEqual(['today', 'tomorrow', 'in 4 days']);
});

it('only claims a weak result when the suggestion comes from one', () => {
  expect(insightText({ performanceArea: 'quiz', recommendedTopic: 'Physics' })?.before).toContain('lowest recent result');
  expect(insightText({ performanceArea: 'course', recommendedTopic: 'Unit test' })?.before).toContain('next assessment');
  expect(insightText({ performanceArea: 'general', recommendedTopic: 'core foundations' })).toBeNull();
  expect(insightText(null)).toBeNull();
});
