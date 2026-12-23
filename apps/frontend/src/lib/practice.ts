export interface PracticeQuestion {
  id: string;
  questionText: string;
  options: string[];
  answer: string;
  difficulty: string;
  hint: string;
}

export interface PracticeSession {
  id: string;
  topic: string;
  subject: string;
  /** 0 means the quiz has no time limit. */
  timeLimitSeconds: number;
  timeTakenSeconds: number;
  /** Question position -> chosen option letter. */
  attempts: Record<number, string>;
  score: number;
  questions: PracticeQuestion[];
  createdAt: string;
}

const LETTERS = 'ABCDEFGH';
const DAY_MS = 86_400_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/** Removes a leading "B)", "B." or "(B)" so the label can be shown separately. */
export function optionText(option: string): string {
  return option.replace(/^\s*\(?[A-H]\s*[).:]\s*/i, '').trim();
}

/** Same rule as the server's marking: "B", "b)", "B. Osmosis" and "Osmosis" all name the same option. */
export function toChoiceLetter(answer: string, options: readonly string[]): string | null {
  const raw = answer.trim();
  if (!raw) return null;
  const wanted = optionText(raw).toLowerCase();
  const byText = wanted ? options.findIndex((option) => optionText(option).toLowerCase() === wanted) : -1;
  if (byText >= 0) return LETTERS[byText] ?? null;
  const letter = /^\(?([A-H])(?:\s*[).:][\s\S]*)?$/i.exec(raw)?.[1]?.toUpperCase();
  return letter && LETTERS.slice(0, options.length).includes(letter) ? letter : null;
}

export function optionLetter(index: number): string {
  return LETTERS[index] ?? String(index + 1);
}

/** Reads a session from the API without trusting its JSON columns. Returns null when it is not a session. */
export function parseSession(data: unknown): PracticeSession | null {
  if (!isRecord(data) || !text(data.id)) return null;
  const questions = (Array.isArray(data.questions) ? data.questions : []).filter(isRecord).map((question) => ({
    id: text(question.id),
    questionText: text(question.questionText),
    options: Array.isArray(question.options) ? question.options.map(String) : [],
    answer: text(question.answer),
    difficulty: text(question.difficulty),
    hint: text(question.hint),
  }));
  const attempts: Record<number, string> = {};
  if (isRecord(data.attempts)) {
    for (const [index, value] of Object.entries(data.attempts)) {
      const letter = toChoiceLetter(String(value ?? ''), questions[Number(index)]?.options ?? []);
      if (letter) attempts[Number(index)] = letter;
    }
  }
  return {
    id: text(data.id),
    topic: text(data.topic),
    subject: text(data.subject),
    timeLimitSeconds: count(data.timeLimitSeconds),
    timeTakenSeconds: count(data.timeTakenSeconds),
    attempts,
    score: count(data.score),
    questions,
    createdAt: text(data.createdAt),
  };
}

/** The server gives every finished quiz a duration of at least one second, even when the score is 0. */
export function isFinished(session: Pick<PracticeSession, 'timeTakenSeconds'>): boolean {
  return session.timeTakenSeconds > 0;
}

export function scorePercent(session: Pick<PracticeSession, 'score' | 'questions'>): number {
  return session.questions.length > 0 ? Math.round((session.score / session.questions.length) * 100) : 0;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

const localDay = (time: number): number => {
  const date = new Date(time);
  // UTC arithmetic on the local calendar date, so a daylight-saving day still counts as one day.
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
};

export interface PracticeStats {
  finished: number;
  /** Null until at least one quiz is finished. */
  accuracy: number | null;
  secondsPerQuestion: number | null;
  streakDays: number;
}

/** Unfinished quizzes are left out: they have no score yet, which is not the same as 0%. */
export function practiceStats(sessions: readonly PracticeSession[], now = new Date()): PracticeStats {
  const finished = sessions.filter(isFinished);
  const questions = finished.reduce((sum, session) => sum + session.questions.length, 0);
  const correct = finished.reduce((sum, session) => sum + session.score, 0);
  const answered = finished.reduce((sum, session) => sum + Object.keys(session.attempts).length, 0);
  const seconds = finished.reduce((sum, session) => sum + session.timeTakenSeconds, 0);

  const days = new Set(finished.map((session) => localDay(Date.parse(session.createdAt))));
  const today = localDay(now.getTime());
  let day = days.has(today) ? today : today - 1;
  let streakDays = 0;
  while (days.has(day)) {
    streakDays += 1;
    day -= 1;
  }

  return {
    finished: finished.length,
    accuracy: questions > 0 ? Math.round((correct / questions) * 100) : null,
    secondsPerQuestion: answered > 0 ? Math.round(seconds / answered) : null,
    streakDays,
  };
}

/** Link to the quiz generator with the topic already filled in. */
export function practiceLink(topic: string, subject = ''): string {
  const params = new URLSearchParams({ topic });
  if (subject) params.set('subject', subject);
  return `/student/practice/generate?${params}`;
}
