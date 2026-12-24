import { describe, expect, it } from 'vitest';
import { lessonDuration, lessonSections, toLines } from '../lesson-content';

describe('toLines', () => {
  it('reads arrays, JSON arrays and plain lines', () => {
    expect(toLines([' a ', '', 3])).toEqual(['a']);
    expect(toLines('["a","b"]')).toEqual(['a', 'b']);
    expect(toLines('- a\n\n2. b\n1984 by Orwell')).toEqual(['a', 'b', '1984 by Orwell']);
    expect(toLines(null)).toEqual([]);
  });
});

describe('lessonSections', () => {
  it('shows markdown content as one section', () => {
    expect(lessonSections('# Heat')).toEqual([{ kind: 'markdown', title: 'Lesson', body: '# Heat' }]);
  });
  it('never shows teacher notes from a generated plan', () => {
    const sections = lessonSections(JSON.stringify({
      introduction: 'Welcome', coreConcepts: ['Entropy'], teacherNotes: 'SECRET', notes: 'SECRET', interaction: 'SECRET', homework: [],
    }));
    expect(sections).toEqual([
      { kind: 'markdown', title: 'Introduction', body: 'Welcome' },
      { kind: 'list', title: 'Core concepts', items: ['Entropy'] },
    ]);
  });
  it('shows nothing for empty or damaged content instead of inventing text', () => {
    expect(lessonSections('')).toEqual([]);
    expect(lessonSections(null)).toEqual([]);
    expect(lessonSections('{"teacherNotes": "SECRET"')).toEqual([]);
  });
});

it('labels a duration only when there is one', () => {
  expect(lessonDuration('45')).toBe('45 min');
  expect(lessonDuration('WEEKLY')).toBe('Weekly plan');
  expect(lessonDuration('')).toBeNull();
  expect(lessonDuration(undefined)).toBeNull();
});
