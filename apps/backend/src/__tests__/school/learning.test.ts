import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  profile: null as any,
  upsert: vi.fn(async ({ update }: any) => update),
  createPlan: vi.fn(async ({ data }: any) => ({ id: 'plan', ...data })),
  retrieve: vi.fn(async () => ''),
  generate: vi.fn(),
  session: null as any,
  streak: null as any,
  streakUpsert: vi.fn(),
  notificationCreate: vi.fn(),
  userUpdate: vi.fn(),
}));
vi.mock('../../config/prisma', () => ({
  default: {
    studentLearningProfile: { findUnique: async () => m.profile, upsert: m.upsert },
    personalizedStudyPlan: { create: m.createPlan },
    user: { findUnique: async () => ({ email: 'a@s.in', role: 'STUDENT', organizationId: 'org', preferences: { theme: 'dark', rollNo: '7' } }), findFirst: async () => ({ id: 'u', email: 'a@s.in', firstName: 'A', lastName: 'S' }), update: m.userUpdate },
    student: { findFirst: async () => ({ id: 'roster-1' }) },
    quizSession: { findUnique: async () => m.session, update: vi.fn(async ({ data }: any) => ({ ...m.session, ...data })) },
    streak: { findUnique: async () => m.streak, upsert: m.streakUpsert },
    notification: { count: async () => 0, findMany: async () => [], createMany: m.notificationCreate },
  },
}));
vi.mock('../../services/rag.service', () => ({ retrieveContext: m.retrieve }));
vi.mock('../../services/ai/ai-orchestrator.service', () => ({ AIOrchestrator: { generate: m.generate } }));
vi.mock('../../services/question-generation.service', () => ({}));
vi.mock('../../services/document-extractor.service', () => ({}));

import { updateQuizSession } from '../../controllers/generation.controller';
import { listNotifications, savePreferences } from '../../api/notifications/controller';
import { LearningIntelligenceService as Learning } from '../../services/learning-intelligence.service';
import { StreakService } from '../../services/streak.service';
import { scoreChoices, toChoiceLetter } from '../../utils/choice-answer';

const options = ['A. Mitosis', 'B. Osmosis', 'C. Lysis', 'D. Budding'];
const makeRes = () => {
  const res: any = { statusCode: 200 };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.json = (b: unknown) => ((res.body = b), res);
  return res;
};
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(m, { profile: null, session: null, streak: null });
});

describe('answer keys', () => {
  it.each([['B', 'B'], ['b)', 'B'], ['B. Osmosis', 'B'], ['osmosis', 'B'], ['(c)', 'C']])('%s is option %s', (answer, letter) => {
    expect(toChoiceLetter(answer, options)).toBe(letter);
  });
  it.each(['', undefined, 'E', 'Photosynthesis', 'Both A and B'])('%s is no option, and is never guessed', (answer) => {
    expect(toChoiceLetter(answer, options)).toBeNull();
  });
  it('an unanswered question or a broken key earns nothing', () => {
    const questions = [{ options, answer: 'B' }, { options, answer: 'B' }, { options, answer: '??' }];
    expect(scoreChoices(questions, { 0: 'B', 2: '??' })).toBe(1);
    expect(scoreChoices(questions, null)).toBe(0);
  });
});

describe('practice quizzes', () => {
  it('are marked by the server, whatever score the browser sends', async () => {
    m.session = { id: 's', userId: 'u', topic: 'Cells', attempts: {}, questions: [{ options, answer: 'B' }, { options, answer: 'C' }] };
    const res = makeRes();
    await updateQuizSession({ params: { id: 's' }, user: { id: 'u' }, body: { score: 99, timeTakenSeconds: 0, attempts: { 0: 'B', 1: 'A' } } } as any, res);
    expect(res.body.data).toMatchObject({ score: 1, timeTakenSeconds: 1 });
    expect(m.upsert.mock.calls[0][0]).toMatchObject({ where: { studentId: 'roster-1' }, update: { masteryLevel: 50, weakConcepts: ['Cells'] } });
  });

  it('cannot be submitted for someone else', async () => {
    m.session = { id: 's', userId: 'someone-else', questions: [] };
    const res = makeRes();
    await updateQuizSession({ params: { id: 's' }, user: { id: 'u' }, body: { attempts: {} } } as any, res);
    expect(res.statusCode).toBe(404);
  });
});

describe('mastery and study plans', () => {
  it('blends new scores with history and moves a topic between weak and strong', async () => {
    m.profile = { masteryLevel: 50, weakConcepts: ['cells', 'Optics'], strongConcepts: [] };
    const updated = await Learning.updateMasteryProfile('roster-1', 100, 'Cells');
    expect(updated).toMatchObject({ masteryLevel: 65, knowledgeGrowth: 15, weakConcepts: ['Optics'], strongConcepts: ['Cells'] });
  });

  it("are built from the student's own weak topics and their own school's material", async () => {
    m.profile = { masteryLevel: 40, weakConcepts: ['Optics'] };
    m.generate.mockResolvedValue({ title: 'Plan', recommendedTopics: ['Lenses'], estimatedTimeMins: 45, difficultyTarget: 'easy' });
    const plan = await Learning.generateStudyPlan({ rosterStudentId: 'roster-1', organizationId: 'org', weakAreas: ['Algebra'] });
    expect(m.retrieve).toHaveBeenCalledWith('Study material for Optics, Algebra', 'org', 5);
    expect(plan).toMatchObject({ studentId: 'roster-1', recommendedTopics: ['Lenses'], difficultyTarget: 'EASY' });
  });

  it('an empty AI reply is an error, not an empty plan', async () => {
    m.generate.mockResolvedValue({ title: 'Plan', recommendedTopics: [] });
    await expect(Learning.generateStudyPlan({ rosterStudentId: 'r', organizationId: 'org' })).rejects.toThrow(/without topics/);
    expect(m.createPlan).not.toHaveBeenCalled();
  });
});

describe('streaks', () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
  it.each([[0, 4, null], [1, 4, 5], [3, 0, 1]])('last active %i day(s) ago: shows %i, then studying records %s', async (days, shown, recorded) => {
    m.streak = { currentStreak: 4, longestStreak: 4, lastActivityDate: daysAgo(days) };
    expect(await StreakService.getCurrentStreak('u')).toBe(shown);
    await StreakService.recordActivity('u');
    if (recorded === null) expect(m.streakUpsert).not.toHaveBeenCalled();
    else expect(m.streakUpsert.mock.calls[0][0].update.currentStreak).toBe(recorded);
  });
});

describe('notifications', () => {
  it('an empty inbox stays empty', async () => {
    const res = makeRes();
    await listNotifications({ user: { id: 'u' }, query: {} } as any, res);
    expect(m.notificationCreate).not.toHaveBeenCalled();
    expect(res.body.data).toEqual([]);
  });

  it('saving notification settings keeps the other preferences', async () => {
    await savePreferences({ user: { id: 'u' }, body: { digestFrequency: 'weekly' } } as any, makeRes());
    expect(m.userUpdate.mock.calls[0][0].data.preferences).toEqual({ theme: 'dark', rollNo: '7', digestFrequency: 'weekly' });
  });
});
