import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  token: null as any,
  successor: null as any,
  revokeTokens: vi.fn(async () => ({ count: 0 })),
  endSession: vi.fn(async () => ({ count: 1 })),
  createToken: vi.fn(async () => ({ id: 'new' })),
  paperUpdate: vi.fn(async ({ data }: any) => data),
  sections: [] as any[],
  generate: vi.fn(),
  groupStudent: null as any,
  transaction: vi.fn(async (ops: unknown[]) => ops),
  memberDelete: vi.fn((args: unknown) => args),
}));
vi.mock('../../config/prisma', () => ({
  default: {
    refreshToken: { findUnique: async () => m.token, findFirst: async () => m.successor, updateMany: m.revokeTokens, create: m.createToken },
    session: { updateMany: m.endSession },
    organization: { findUnique: async () => ({ status: 'ACTIVE' }) },
    generatedPaper: {
      findUnique: async () => ({ id: 'p', assignmentId: 'a', title: 'Old', totalMarks: 10, sections: m.sections, canonicalMetadata: { subject: 'Physics' } }),
      update: m.paperUpdate,
    },
    group: { findFirst: async () => ({ id: 'g' }) },
    groupStudent: { findFirst: async () => m.groupStudent, delete: (args: unknown) => args },
    groupMember: { deleteMany: m.memberDelete },
    $transaction: m.transaction,
  },
}));
vi.mock('../../security/assignment-access', () => ({
  assertCanMutatePaper: async () => ({ id: 'a', title: 'Laws of motion', subject: 'Physics' }),
  assertCanViewPaper: vi.fn(), handleAccessError: () => false,
}));
vi.mock('../../services/ai/ai-orchestrator.service', () => ({ AIOrchestrator: { generate: m.generate } }));
vi.mock('../../queues/pdf.queue', () => ({ getPdfQueue: () => ({ add: vi.fn() }) }));
vi.mock('../../services/pdf.service', () => ({}));

import { deleteStudent } from '../../controllers/group.controller';
import { regenerateQuestionHandler, updatePaperHandler } from '../../controllers/paper.controller';
import { ValidationError } from '../../api/common/errors';
import { parseGroupStudents } from '../../services/admin/group.service';
import { rotateRefreshToken } from '../../services/auth.service';
import { buildCanonicalPaperMetadata } from '../../services/canonical-metadata.service';
import { DailyLimitService } from '../../services/daily-limit.service';

const ago = (ms: number) => new Date(Date.now() - ms);
const token = (over: object = {}) => ({
  id: 't', userId: 'u', sessionId: 's', isRevoked: false, createdAt: ago(60_000), expiresAt: ago(-60_000),
  session: { isActive: true }, user: { id: 'u', email: 'u@s.in', status: 'ACTIVE', role: 'TEACHER', organizationId: 'org' }, ...over,
});
const makeRes = () => {
  const res: any = { statusCode: 200 };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.json = (b: unknown) => ((res.body = b), res);
  return res;
};
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(m, { token: token(), successor: null, groupStudent: null, sections: [] });
});

describe('refreshing a session', () => {
  it('replaces the token', async () => {
    const result = await rotateRefreshToken('raw');
    expect(result.accessToken).toBeTruthy();
    expect(m.createToken).toHaveBeenCalledTimes(1);
    // A second tab that sees the old token revoked must already be able to see its successor.
    expect(m.createToken.mock.invocationCallOrder[0]).toBeLessThan(m.revokeTokens.mock.invocationCallOrder[0]);
  });

  it('a second tab using the token replaced a moment ago stays signed in', async () => {
    Object.assign(m, { token: token({ isRevoked: true }), successor: { createdAt: ago(2_000) } });
    await expect(rotateRefreshToken('raw')).resolves.toHaveProperty('newRefreshToken');
    expect(m.endSession).not.toHaveBeenCalled();
  });

  it.each([
    ['long after it was replaced', { isRevoked: true }, ago(60_000)],
    ['after signing out', { isRevoked: true, session: { isActive: false } }, ago(1_000)],
  ])('an old token used %s ends the whole session', async (_when, over, successorAt) => {
    Object.assign(m, { token: token(over), successor: { createdAt: successorAt } });
    await expect(rotateRefreshToken('raw')).rejects.toMatchObject({ code: 'REFRESH_TOKEN_REUSED' });
    expect(m.endSession).toHaveBeenCalled();
    expect(m.createToken).not.toHaveBeenCalled();
  });
});

describe('daily limits', () => {
  it('give back an attempt that failed on our side, and never go below zero', async () => {
    const redis = { get: vi.fn(async () => '2'), decr: vi.fn() };
    const limits = new DailyLimitService(redis as any);
    await limits.refund('u', 'STUDENT', 'quiz');
    expect(redis.decr).toHaveBeenCalledTimes(1);
    redis.get.mockResolvedValue(null as any);
    await limits.refund('u', 'STUDENT', 'quiz');
    await limits.refund('u', 'ADMIN', 'quiz');
    expect(redis.decr).toHaveBeenCalledTimes(1);
  });
});

describe('editing a paper', () => {
  const save = async (body: object) => {
    const res = makeRes();
    await updatePaperHandler({ params: { id: 'p' }, body } as any, res);
    return res;
  };

  it('keeps the school name and duration the teacher typed', async () => {
    await save({ title: 'New', canonicalMetadata: { schoolName: 'Green Valley', durationMinutes: 90, generatedMarks: 1 } });
    const data = m.paperUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({ duration: 90, canonicalMetadata: { subject: 'Physics', schoolName: 'Green Valley', durationMinutes: 90 } });
    expect(data.canonicalMetadata).not.toHaveProperty('generatedMarks');
    const shown = buildCanonicalPaperMetadata({ title: 'A', subject: 'Physics', duration: 45, schoolName: 'Old' }, { ...data, sections: [] });
    expect(shown).toMatchObject({ schoolName: 'Green Valley', durationMinutes: 90 });
  });

  it('rejects values that would corrupt the paper', async () => {
    for (const body of [{ totalMarks: 'many' }, { sections: 'none' }, { canonicalMetadata: { durationMinutes: 0 } }]) {
      expect((await save(body)).statusCode).toBe(400);
    }
    expect(m.paperUpdate).not.toHaveBeenCalled();
  });
});

describe('replacing one question', () => {
  const question = (over: object) => ({ id: 'q1', question: 'State the first law.', difficulty: 'easy', bloomLevel: 'REMEMBER', marks: 3, answer: { text: 'old' }, ...over });
  const replace = async (body: object, target: object) => {
    m.sections = [{ title: 'Section A', questions: [question(target)] }];
    const res = makeRes();
    await regenerateQuestionHandler({ params: { id: 'p' }, body } as any, res);
    return res;
  };
  const at = { sectionIndex: 0, questionIndex: 0 };
  const prompt = () => m.generate.mock.calls[0][0].taskInstructions as string;

  it('asks for the same type of question on the subject of the paper', async () => {
    m.generate.mockResolvedValue({ question_text: 'Define inertia.', options: ['A. x', 'B. y', 'C. z', 'D. w'], answer: 'Resistance to change in motion.' });
    const res = await replace({ ...at, difficulty: 'hard', bloomLevel: 'APPLY' }, { type: 'short-answer' });
    expect(res.statusCode).toBe(200);
    expect(prompt()).toContain('Subject: Physics');
    expect(prompt()).toContain('Topic: Laws of motion');
    expect(prompt()).toContain('State the first law.');
    expect(prompt()).toContain('short-answer question');
    expect(prompt()).not.toMatch(/Section A|General|multiple-choice/);
    // No options, and no made-up explanation when the AI gave none.
    expect(res.body.data.newQuestion).toEqual({
      id: 'q1', question: 'Define inertia.', type: 'short-answer', difficulty: 'hard', bloomLevel: 'APPLY', marks: 3,
      answer: { text: 'Resistance to change in motion.' },
    });
  });

  it('keeps multiple choice as multiple choice, with the real explanation', async () => {
    m.generate.mockResolvedValue({ question_text: 'Unit of force?', options: ['A. joule', 'B. newton', 'C. watt', 'D. pascal'], answer: 'newton', explanation: 'F = ma.' });
    const { newQuestion } = (await replace(at, { type: 'mcq' })).body.data;
    expect(newQuestion.options[1]).toEqual({ key: 'B', text: 'newton' });
    expect(newQuestion.answer).toEqual({ text: 'B', explanation: 'F = ma.' });
    expect(newQuestion).toMatchObject({ difficulty: 'easy', bloomLevel: 'REMEMBER' });
  });

  it('counts the blanks, and refuses an unusable true/false answer', async () => {
    m.generate.mockResolvedValue({ question_text: 'Force is ____ times ____.', answer: 'mass, acceleration' });
    expect((await replace(at, { type: 'fill-blank', blanks: 1 })).body.data.newQuestion).toMatchObject({ type: 'fill-blank', blanks: 2 });
    m.paperUpdate.mockClear();
    m.generate.mockResolvedValue({ question_text: 'Mass is a force.', answer: 'maybe' });
    expect((await replace(at, { type: 'true-false' })).statusCode).toBe(500);
    expect(m.paperUpdate).not.toHaveBeenCalled();
  });

  it.each([{ sectionIndex: 0 }, { sectionIndex: -1, questionIndex: 0 }, { sectionIndex: '__proto__', questionIndex: 0 }, { ...at, difficulty: 'extreme' }, { ...at, bloomLevel: 'GUESS' }])(
    'rejects %j', async (body) => {
      expect((await replace(body, { type: 'mcq' })).statusCode).toBe(400);
      expect(m.generate).not.toHaveBeenCalled();
    });

  it('answers 404 for a position that does not exist', async () => {
    expect((await replace({ sectionIndex: 0, questionIndex: 9 }, { type: 'mcq' })).statusCode).toBe(404);
  });
});

describe('class groups', () => {
  it('removing a pupil also ends their access to the group chat', async () => {
    m.groupStudent = { id: 'gs', email: 'pupil@s.in' };
    const res = makeRes();
    await deleteStudent({ user: { id: 'u', organizationId: 'org' }, params: { id: 'g', studentId: 'gs' } } as any, res);
    expect(res.body.success).toBe(true);
    expect(m.memberDelete).toHaveBeenCalledWith({
      where: { groupId: 'g', role: { not: 'OWNER' }, user: { email: { equals: 'pupil@s.in', mode: 'insensitive' } } },
    });
  });

  it('never invents contact details', () => {
    expect(parseGroupStudents('g', [{ name: 'Asha' }])).toEqual([{ groupId: 'g', classStudentId: null, name: 'Asha', rollNo: '', email: '' }]);
    expect(() => parseGroupStudents('g', [{ email: 'x@s.in' }])).toThrow(ValidationError);
  });
});
