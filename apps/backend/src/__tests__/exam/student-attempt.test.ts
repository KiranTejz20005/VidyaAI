import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row { id: string; assignmentId: string; studentId: string; status: string; fileUrl: string; fileType: string; [k: string]: unknown }

const db = vi.hoisted(() => ({ rows: [] as any[] }));

vi.mock('../../config/prisma', () => {
  const matches = (row: any, where: any) =>
    Object.entries(where).every(([key, want]: [string, any]) => (want && typeof want === 'object' ? want.in.includes(row[key]) : row[key] === want));
  const byKey = ({ assignmentId_studentId: k }: any) =>
    db.rows.find((r) => r.assignmentId === k.assignmentId && r.studentId === k.studentId) ?? null;
  return {
    default: {
      studentSubmission: {
        findUnique: vi.fn(async ({ where }: any) => byKey(where)),
        findUniqueOrThrow: vi.fn(async ({ where }: any) => byKey(where)),
        updateMany: vi.fn(async ({ where, data }: any) => {
          const hit = db.rows.filter((r) => matches(r, where));
          hit.forEach((r) => Object.assign(r, data));
          return { count: hit.length };
        }),
        create: vi.fn(async ({ data }: any) => {
          if (db.rows.some((r) => r.assignmentId === data.assignmentId && r.studentId === data.studentId)) {
            throw Object.assign(new Error('unique'), { code: 'P2002' });
          }
          const row = { id: `s${db.rows.length + 1}`, ...data };
          db.rows.push(row);
          return row;
        }),
      },
    },
  };
});

import {
  AttemptError,
  assertCanSubmit,
  isPastDeadline,
  saveAttemptDraft,
  startAttempt,
  submitAttempt,
} from '../../services/student-attempt.service';

const day = 24 * 60 * 60 * 1000;
const owner = (over: Record<string, unknown> = {}) => ({
  assignment: { id: 'a1', status: 'PUBLISHED', dueDate: new Date(Date.now() + day), ...over } as any,
  studentId: 'stu',
  organizationId: 'org',
});
const seed = (status: string, over: Partial<Row> = {}) =>
  db.rows.push({ id: 's1', assignmentId: 'a1', studentId: 'stu', status, fileUrl: '', fileType: 'NONE', ...over });
const answer = { fileUrl: 'storage:students/a1/x.pdf', fileType: 'PDF' };
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AttemptError ? e.code : e));

beforeEach(() => {
  db.rows.length = 0;
});

describe('deadline', () => {
  it('treats a date-only due date as the end of that day', () => {
    const due = new Date('2026-03-10T00:00:00.000Z');
    expect(isPastDeadline(due, new Date('2026-03-10T18:00:00Z'))).toBe(false);
    expect(isPastDeadline(due, new Date('2026-03-11T00:00:00Z'))).toBe(true);
  });

  it('honours an exact time when one was set', () => {
    const due = new Date('2026-03-10T09:30:00.000Z');
    expect(isPastDeadline(due, new Date('2026-03-10T09:30:01Z'))).toBe(true);
  });
});

describe('submitting', () => {
  it('turns a draft into a submission', async () => {
    seed('IN_PROGRESS', { fileType: 'DRAFT', fileUrl: '{"1":"x"}' });
    expect(await submitAttempt(owner(), answer)).toMatchObject({ status: 'SUBMITTED', ...answer });
  });

  it('works without opening the assessment first', async () => {
    expect(await submitAttempt(owner(), answer)).toMatchObject({ status: 'SUBMITTED' });
  });

  it.each(['SUBMITTED', 'UNDER_REVIEW', 'GRADED', 'RESULT_PUBLISHED', 'ARCHIVED'])(
    'never replaces an attempt that is %s',
    async (status) => {
      seed(status, { fileUrl: 'original' });
      expect(await code(assertCanSubmit(owner()))).toBe('ALREADY_SUBMITTED');
      expect(await code(submitAttempt(owner(), answer))).toBe('ALREADY_SUBMITTED');
      expect(db.rows[0]).toMatchObject({ status, fileUrl: 'original' });
    },
  );

  it('refuses after the deadline and when the assessment is not open', async () => {
    expect(await code(submitAttempt(owner({ dueDate: new Date(Date.now() - 2 * day) }), answer))).toBe('DEADLINE_PASSED');
    expect(await code(submitAttempt(owner({ status: 'COMPLETED' }), answer))).toBe('ASSESSMENT_CLOSED');
    expect(db.rows).toHaveLength(0);
  });

  it('accepts exactly one of two simultaneous submissions', async () => {
    const results = await Promise.all([code(submitAttempt(owner(), answer)), code(submitAttempt(owner(), answer))]);
    expect(results.sort()).toEqual(['ALREADY_SUBMITTED', 'ok']);
  });
});

describe('drafts', () => {
  it('a late autosave cannot undo a submission', async () => {
    seed('SUBMITTED', { fileUrl: 'final' });
    expect(await code(saveAttemptDraft(owner(), '{"1":"late"}'))).toBe('ALREADY_SUBMITTED');
    expect(db.rows[0]).toMatchObject({ status: 'SUBMITTED', fileUrl: 'final' });
  });

  it('starting again keeps an existing draft', async () => {
    seed('IN_PROGRESS', { fileType: 'DRAFT', fileUrl: '{"1":"work"}' });
    expect(await startAttempt(owner())).toMatchObject({ status: 'IN_PROGRESS', fileUrl: '{"1":"work"}' });
  });

  it('a student may still open their attempt after the deadline, but not start a new one', async () => {
    const late = owner({ dueDate: new Date(Date.now() - 2 * day) });
    expect(await code(startAttempt(late))).toBe('DEADLINE_PASSED');
    seed('GRADED');
    expect(await startAttempt(late)).toMatchObject({ status: 'GRADED' });
  });
});
