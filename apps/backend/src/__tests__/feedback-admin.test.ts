import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

const m = vi.hoisted(() => ({
  prisma: {
    aiFeedback: { groupBy: vi.fn(), count: vi.fn(), findMany: vi.fn() },
    tutorMessage: { findMany: vi.fn() },
    lessonPlan: { findMany: vi.fn() },
    assignment: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
  redisEval: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ default: m.prisma }));
vi.mock('../config/redis', () => ({ getRedisClient: () => ({ eval: m.redisEval }) }));

import { getFeedbackSummary, getLowRatedFeedback } from '../services/feedback-admin.service';
import { getLowRated, getSummary } from '../controllers/feedback-admin.controller';
import { feedbackSubmitRateLimiter } from '../middlewares/rate-limit.middleware';

const window = { from: new Date('2026-01-01T00:00:00Z'), to: new Date('2026-01-31T00:00:00Z') };

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.tutorMessage.findMany.mockResolvedValue([]);
  m.prisma.lessonPlan.findMany.mockResolvedValue([]);
  m.prisma.assignment.findMany.mockResolvedValue([]);
});

describe('getFeedbackSummary', () => {
  it('aggregates totals, rates, type, prompt, model and daily trend', async () => {
    m.prisma.aiFeedback.groupBy
      .mockResolvedValueOnce([
        { targetType: 'tutor_message', rating: 'POSITIVE', _count: { _all: 6 } },
        { targetType: 'tutor_message', rating: 'NEGATIVE', _count: { _all: 2 } },
        { targetType: 'lesson_plan', rating: 'POSITIVE', _count: { _all: 2 } },
      ])
      .mockResolvedValueOnce([
        { promptTemplateId: 't1', promptVersionId: 'v1', model: 'm1', rating: 'POSITIVE', _count: { _all: 5 } },
        { promptTemplateId: 't1', promptVersionId: 'v1', model: 'm1', rating: 'NEGATIVE', _count: { _all: 1 } },
        { promptTemplateId: null, promptVersionId: null, model: null, rating: 'POSITIVE', _count: { _all: 3 } },
        { promptTemplateId: 't1', promptVersionId: 'v2', model: 'm1', rating: 'NEGATIVE', _count: { _all: 1 } },
      ]);
    m.prisma.$queryRaw.mockResolvedValue([
      { day: '2026-01-02', rating: 'POSITIVE', count: BigInt(4) },
      { day: '2026-01-02', rating: 'NEGATIVE', count: BigInt(1) },
      { day: '2026-01-03', rating: 'POSITIVE', count: 5 },
    ]);

    const out = await getFeedbackSummary({ ...window, organizationId: 'org1' });

    expect(out).toMatchObject({ total: 10, positive: 8, negative: 2, positiveRate: 0.8, averageRating: 0.6 });
    expect(out.byTargetType[0]).toMatchObject({ targetType: 'tutor_message', total: 8, positive: 6, negative: 2, positiveRate: 0.75 });
    expect(out.byPromptTemplate).toHaveLength(3);
    expect(out.byPromptTemplate[0]).toMatchObject({ promptTemplateId: 't1', promptVersionId: 'v1', model: 'm1', total: 6 });
    expect(out.byModel.find((b) => b.model === 'm1')).toMatchObject({ total: 7, positive: 5, negative: 2 });
    expect(out.byModel.find((b) => b.model === null)).toMatchObject({ total: 3 });
    expect(out.trend).toEqual([
      { date: '2026-01-02', total: 5, positive: 4, negative: 1 },
      { date: '2026-01-03', total: 5, positive: 5, negative: 0 },
    ]);
    expect(m.prisma.aiFeedback.groupBy.mock.calls[0][0].where).toMatchObject({ organizationId: 'org1' });
  });

  it('returns nulls for rates when there is no data', async () => {
    m.prisma.aiFeedback.groupBy.mockResolvedValue([]);
    m.prisma.$queryRaw.mockResolvedValue([]);
    const out = await getFeedbackSummary(window);
    expect(out).toMatchObject({ total: 0, positiveRate: null, averageRating: null, trend: [] });
    expect(m.prisma.aiFeedback.groupBy.mock.calls[0][0].where).not.toHaveProperty('organizationId');
  });
});

describe('getLowRatedFeedback', () => {
  it('only lists NEGATIVE rows, applies filters, paginates and attaches previews', async () => {
    m.prisma.aiFeedback.count.mockResolvedValue(45);
    m.prisma.aiFeedback.findMany.mockResolvedValue([
      {
        id: 'f1', createdAt: new Date(), updatedAt: new Date(), userId: 'u1', organizationId: 'org1',
        targetType: 'tutor_message', targetId: 'm1', rating: 'NEGATIVE', tags: ['Inaccurate'], comment: 'wrong',
        promptTemplateId: 't1', promptVersionId: 'v1', model: 'm1',
      },
      {
        id: 'f2', createdAt: new Date(), updatedAt: new Date(), userId: 'u1', organizationId: 'org1',
        targetType: 'lesson_plan', targetId: 'gone', rating: 'NEGATIVE', tags: [], comment: null,
        promptTemplateId: null, promptVersionId: null, model: null,
      },
    ]);
    m.prisma.tutorMessage.findMany.mockResolvedValue([{ id: 'm1', content: 'x'.repeat(500) }]);

    const out = await getLowRatedFeedback({
      ...window, organizationId: 'org1', page: 2, limit: 20, model: 'm1', tag: 'Inaccurate', hasComment: true, promptVersionId: 'v1',
    });

    const args = m.prisma.aiFeedback.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({
      rating: 'NEGATIVE', organizationId: 'org1', model: 'm1', promptVersionId: 'v1',
      tags: { has: 'Inaccurate' }, comment: { not: null },
    });
    expect(args).toMatchObject({ skip: 20, take: 20, orderBy: { createdAt: 'desc' } });
    expect(out).toMatchObject({ page: 2, limit: 20, total: 45, totalPages: 3 });
    expect(out.items[0].targetPreview).toHaveLength(200);
    expect(out.items[1].targetPreview).toBeNull();
    expect(m.prisma.lessonPlan.findMany).toHaveBeenCalledTimes(1);
    expect(m.prisma.assignment.findMany).not.toHaveBeenCalled();
  });
});

function makeRes() {
  const res: Partial<Response> & { body?: unknown } = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn((b) => { res.body = b; return res as Response; });
  return res as Response & { body: any };
}
const reqOf = (user: object, query: object = {}) => ({ user, query }) as unknown as Request;

describe('admin controller scoping', () => {
  beforeEach(() => {
    m.prisma.aiFeedback.groupBy.mockResolvedValue([]);
    m.prisma.$queryRaw.mockResolvedValue([]);
    m.prisma.aiFeedback.count.mockResolvedValue(0);
    m.prisma.aiFeedback.findMany.mockResolvedValue([]);
  });

  it('pins ADMIN to their own org and ignores the organizationId query', async () => {
    const res = makeRes();
    await getSummary(reqOf({ id: 'a', role: 'ADMIN', organizationId: 'org1' }, { organizationId: 'org2' }), res);
    expect(m.prisma.aiFeedback.groupBy.mock.calls[0][0].where.organizationId).toBe('org1');
    expect(res.body.status).toBe('success');
  });

  it('rejects an ADMIN with no organization (sentinel)', async () => {
    await expect(
      getSummary(reqOf({ id: 'a', role: 'ADMIN', organizationId: '00000000-0000-0000-0000-000000000000' }), makeRes())
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('lets SUPER_ADMIN filter by org or see everything', async () => {
    await getSummary(reqOf({ id: 's', role: 'SUPER_ADMIN', organizationId: '00000000-0000-0000-0000-000000000000' }, { organizationId: 'org2' }), makeRes());
    expect(m.prisma.aiFeedback.groupBy.mock.calls[0][0].where.organizationId).toBe('org2');

    m.prisma.aiFeedback.groupBy.mockClear();
    await getSummary(reqOf({ id: 's', role: 'SUPER_ADMIN', organizationId: '00000000-0000-0000-0000-000000000000' }), makeRes());
    expect(m.prisma.aiFeedback.groupBy.mock.calls[0][0].where).not.toHaveProperty('organizationId');
  });

  it('validates low-rated query params and applies defaults', async () => {
    const res = makeRes();
    await getLowRated(reqOf({ id: 'a', role: 'ADMIN', organizationId: 'org1' }), res);
    expect(m.prisma.aiFeedback.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 20 });
    expect(res.body.data).toMatchObject({ page: 1, limit: 20, total: 0, items: [] });

    await expect(
      getLowRated(reqOf({ id: 'a', role: 'ADMIN', organizationId: 'org1' }, { limit: '500' }), makeRes())
    ).rejects.toThrow();
    await expect(
      getLowRated(reqOf({ id: 'a', role: 'ADMIN', organizationId: 'org1' }, { targetType: 'bogus' }), makeRes())
    ).rejects.toThrow();
  });

  it('parses hasComment=false as a no-comment filter', async () => {
    await getLowRated(reqOf({ id: 'a', role: 'ADMIN', organizationId: 'org1' }, { hasComment: 'false' }), makeRes());
    expect(m.prisma.aiFeedback.findMany.mock.calls[0][0].where.comment).toBeNull();
  });
});

describe('admin routes RBAC', () => {
  it('only ADMIN and SUPER_ADMIN pass the route authorize guard', async () => {
    const { authorize } = await import('../middlewares/auth.middleware');
    const guard = authorize(['ADMIN', 'SUPER_ADMIN']);
    const run = (role: string) => {
      const res = makeRes();
      const next = vi.fn();
      guard({ user: { id: 'x', role } } as unknown as Request, res, next as NextFunction);
      return { res, next };
    };
    expect(run('ADMIN').next).toHaveBeenCalled();
    expect(run('SUPER_ADMIN').next).toHaveBeenCalled();
    for (const role of ['TEACHER', 'STUDENT']) {
      const { res, next } = run(role);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    }
  });
});

describe('feedbackSubmitRateLimiter', () => {
  const call = async () => {
    const res = makeRes();
    const next = vi.fn();
    await feedbackSubmitRateLimiter({ user: { id: 'u1' } } as unknown as Request, res, next);
    return { res, next };
  };

  it('allows requests under the per-user limit, keyed by user', async () => {
    m.redisEval.mockResolvedValue([1, 1]);
    const { next } = await call();
    expect(next).toHaveBeenCalled();
    expect(m.redisEval.mock.calls[0][2]).toBe('limit:feedback:user:u1:minute');
  });

  it('returns 429 with Retry-After once the limit is hit', async () => {
    m.redisEval.mockResolvedValue([0, 30]);
    const res = makeRes();
    (res as any).setHeader = vi.fn();
    const next = vi.fn();
    await feedbackSubmitRateLimiter({ user: { id: 'u1' } } as unknown as Request, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(429);
    expect((res as any).setHeader).toHaveBeenCalledWith('Retry-After', '60');
  });

  it('fails open when Redis is unavailable', async () => {
    m.redisEval.mockRejectedValue(new Error('down'));
    const { next } = await call();
    expect(next).toHaveBeenCalled();
  });
});
