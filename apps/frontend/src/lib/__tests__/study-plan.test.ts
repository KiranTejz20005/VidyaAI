import { describe, expect, it } from 'vitest';
import { readDoneTasks, parseStudyPlan } from '../study-plan';

const plan = {
  id: 'p1',
  title: 'Physics catch-up',
  difficultyTarget: 'medium',
  createdAt: '2026-05-10T09:00:00.000Z',
  dailyPlan: [
    { title: 'Entropy', subject: 'Physics', estimatedMinutes: 20, difficulty: 'MEDIUM', learningOutcome: 'Review Entropy' },
    { title: 'Heat', subject: 'Physics', estimatedMinutes: 25, difficulty: 'MEDIUM', learningOutcome: 'Review Heat' },
    { title: '' },
  ],
};

describe('parseStudyPlan', () => {
  it('returns null when there is no plan', () => {
    expect(parseStudyPlan(null)).toBeNull();
  });
  it('reads the fields the API sends and drops tasks without a title', () => {
    const parsed = parseStudyPlan(plan);
    expect(parsed?.tasks.map((task) => task.title)).toEqual(['Entropy', 'Heat']);
    expect(parsed?.difficultyTarget).toBe('MEDIUM');
    expect(parsed?.estimatedTimeMins).toBe(45);
  });
  it('prefers the total time given by the server', () => {
    expect(parseStudyPlan({ ...plan, estimatedTimeMins: 90 })?.estimatedTimeMins).toBe(90);
  });
});

describe('readDoneTasks', () => {
  const parsed = parseStudyPlan(plan)!;
  it('restores ticks for the same plan only', () => {
    expect(readDoneTasks({ planId: 'p1', done: ['Heat', 'Gone', 3] }, parsed)).toEqual(['Heat']);
    expect(readDoneTasks({ planId: 'old', done: ['Heat'] }, parsed)).toEqual([]);
  });
  it('ignores missing or damaged data', () => {
    expect(readDoneTasks(undefined, parsed)).toEqual([]);
    expect(readDoneTasks({ planId: 'p1', done: 'Heat' }, parsed)).toEqual([]);
  });
});
