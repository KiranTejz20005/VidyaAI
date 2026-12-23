import { describe, expect, it } from 'vitest';
import {
  formatClock, isFinished, optionText, parseSession, practiceLink, practiceStats, scorePercent, toChoiceLetter,
  type PracticeSession,
} from '../practice';

const OPTIONS = ['A) Diffusion', 'B) Osmosis', 'C) Mitosis', 'D) Meiosis'];
const question = { id: 'q', questionText: 'Q', options: OPTIONS, answer: 'B', difficulty: 'EASY', hint: '' };

function session(overrides: Partial<PracticeSession> = {}): PracticeSession {
  return {
    id: 's', topic: 'Cells', subject: 'Biology', timeLimitSeconds: 300, timeTakenSeconds: 0, attempts: {}, score: 0,
    questions: [question, question], createdAt: new Date(2026, 4, 10, 9).toISOString(), ...overrides,
  };
}

describe('toChoiceLetter', () => {
  it.each(['B', 'b)', '(B)', 'B. Osmosis', 'Osmosis'])('reads %s as option B', (answer) => {
    expect(toChoiceLetter(answer, OPTIONS)).toBe('B');
  });
  it('does not invent a letter for an answer outside the options', () => {
    expect(toChoiceLetter('E', OPTIONS)).toBeNull();
    expect(toChoiceLetter('Photosynthesis', OPTIONS)).toBeNull();
    expect(toChoiceLetter('', OPTIONS)).toBeNull();
  });
  it('removes the label from the shown text', () => {
    expect(optionText('B) Osmosis')).toBe('Osmosis');
    expect(optionText('Carbon')).toBe('Carbon');
  });
});

describe('parseSession', () => {
  it('normalises stored attempts to option letters', () => {
    const parsed = parseSession({ ...session(), attempts: { 0: 'Osmosis', 1: 'nonsense' } });
    expect(parsed?.attempts).toEqual({ 0: 'B' });
  });
  it('survives missing JSON columns and rejects a non-session', () => {
    expect(parseSession({ id: 's', attempts: null, questions: null })).toMatchObject({ attempts: {}, questions: [] });
    expect(parseSession(null)).toBeNull();
    expect(parseSession({})).toBeNull();
  });
});

describe('isFinished', () => {
  it('counts a finished quiz with a score of 0 as finished', () => {
    expect(isFinished(session({ timeTakenSeconds: 12, score: 0 }))).toBe(true);
  });
  it('does not count saved answers without a duration as finished', () => {
    expect(isFinished(session({ attempts: { 0: 'B' }, score: 1 }))).toBe(false);
  });
});

describe('practiceStats', () => {
  const now = new Date(2026, 4, 10, 18);
  const day = (date: number) => new Date(2026, 4, date, 9).toISOString();

  it('has no accuracy or speed when nothing is finished', () => {
    expect(practiceStats([session()], now)).toEqual({ finished: 0, accuracy: null, secondsPerQuestion: null, streakDays: 0 });
  });
  it('leaves unfinished quizzes out of the average', () => {
    const done = session({ timeTakenSeconds: 40, score: 2, attempts: { 0: 'B', 1: 'B' } });
    expect(practiceStats([done, session()], now)).toEqual({ finished: 1, accuracy: 100, secondsPerQuestion: 20, streakDays: 1 });
  });
  it('counts consecutive days and keeps a streak that ended yesterday', () => {
    const done = (date: number) => session({ timeTakenSeconds: 10, createdAt: day(date) });
    expect(practiceStats([done(9), done(8), done(6)], now).streakDays).toBe(2);
    expect(practiceStats([done(7)], now).streakDays).toBe(0);
  });
});

it('formats scores, clocks and links', () => {
  expect(scorePercent(session({ score: 1 }))).toBe(50);
  expect(scorePercent(session({ questions: [] }))).toBe(0);
  expect(formatClock(65)).toBe('1:05');
  expect(formatClock(-3)).toBe('0:00');
  expect(practiceLink('Heat & work', 'Physics')).toBe('/student/practice/generate?topic=Heat+%26+work&subject=Physics');
});
