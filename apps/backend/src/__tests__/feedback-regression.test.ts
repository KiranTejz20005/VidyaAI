import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    aiFeedback: { findMany: vi.fn() },
    tutorMessage: { findUnique: vi.fn(), findFirst: vi.fn() },
    feedbackRegressionCase: { findMany: vi.fn(), create: vi.fn(), count: vi.fn() },
  },
}));

vi.mock('../config/prisma', () => ({ default: m.prisma }));

import {
  isLowRating,
  listFeedbackRegressionCases,
  syncFeedbackRegressionCases,
} from '../services/feedback-regression.service';

const fb = (over: Record<string, unknown> = {}) => ({
  id: 'f1', targetType: 'tutor_message', targetId: 'a1', rating: 'NEGATIVE',
  organizationId: 'org1', comment: 'Wrong formula', tags: ['Inaccurate'], createdAt: new Date(), ...over,
});
const answer = (over: Record<string, unknown> = {}) => ({
  id: 'a1', sessionId: 's1', role: 'ASSISTANT', content: 'E=mc3', ragReferences: [{ id: 'c1' }],
  createdAt: new Date(), session: { id: 's1', organizationId: 'org1' }, ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  m.prisma.aiFeedback.findMany.mockResolvedValue([fb()]);
  m.prisma.feedbackRegressionCase.findMany.mockResolvedValue([]);
  m.prisma.tutorMessage.findUnique.mockResolvedValue(answer());
  m.prisma.tutorMessage.findFirst.mockResolvedValue({ id: 'q1', content: 'What is E?' });
  m.prisma.feedbackRegressionCase.create.mockResolvedValue({});
});

describe('isLowRating', () => {
  it('flags NEGATIVE and numeric <= 2 only', () => {
    expect(isLowRating('NEGATIVE')).toBe(true);
    expect(isLowRating(2)).toBe(true);
    expect(isLowRating('POSITIVE')).toBe(false);
    expect(isLowRating(4)).toBe(false);
    expect(isLowRating('')).toBe(false);
  });
});

describe('syncFeedbackRegressionCases', () => {
  it('builds a case from the preceding student message and answer', async () => {
    const r = await syncFeedbackRegressionCases({ organizationId: 'org1' });
    expect(r).toEqual({ created: 1, skipped: 0 });
    expect(m.prisma.aiFeedback.findMany.mock.calls[0][0].where).toMatchObject({
      targetType: 'tutor_message', rating: 'NEGATIVE', organizationId: 'org1',
    });
    const data = m.prisma.feedbackRegressionCase.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      feedbackId: 'f1', organizationId: 'org1', question: 'What is E?', answer: 'E=mc3',
      failureReason: 'Tags: Inaccurate | Wrong formula',
    });
  });

  it('skips feedback that already has a case (idempotent)', async () => {
    m.prisma.feedbackRegressionCase.findMany.mockResolvedValue([{ feedbackId: 'f1' }]);
    expect(await syncFeedbackRegressionCases()).toEqual({ created: 0, skipped: 1 });
    expect(m.prisma.feedbackRegressionCase.create).not.toHaveBeenCalled();
  });

  it('treats a unique-key race as skipped', async () => {
    m.prisma.feedbackRegressionCase.create.mockRejectedValue({ code: 'P2002' });
    expect(await syncFeedbackRegressionCases()).toEqual({ created: 0, skipped: 1 });
  });

  it('skips missing messages, missing questions, and cross-org rows', async () => {
    m.prisma.aiFeedback.findMany.mockResolvedValue([fb({ id: 'f1' }), fb({ id: 'f2' }), fb({ id: 'f3', organizationId: null })]);
    m.prisma.tutorMessage.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(answer())
      .mockResolvedValueOnce(answer({ session: { id: 's1', organizationId: 'other' } }));
    m.prisma.tutorMessage.findFirst.mockResolvedValue(null);
    expect(await syncFeedbackRegressionCases({ organizationId: 'org1' })).toEqual({ created: 0, skipped: 3 });
  });

  it('falls back to the session organization when feedback has none', async () => {
    m.prisma.aiFeedback.findMany.mockResolvedValue([fb({ organizationId: null })]);
    await syncFeedbackRegressionCases();
    expect(m.prisma.feedbackRegressionCase.create.mock.calls[0][0].data.organizationId).toBe('org1');
  });
});

describe('listFeedbackRegressionCases', () => {
  it('scopes by organization and returns total', async () => {
    m.prisma.feedbackRegressionCase.findMany.mockResolvedValue([{ id: 'c1' }]);
    m.prisma.feedbackRegressionCase.count.mockResolvedValue(1);
    const r = await listFeedbackRegressionCases({ organizationId: 'org1' }, 10, 0);
    expect(r).toEqual({ items: [{ id: 'c1' }], total: 1 });
    expect(m.prisma.feedbackRegressionCase.findMany.mock.calls[0][0].where).toEqual({ organizationId: 'org1' });
  });
});
