import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => {
  const model = () => ({
    count: vi.fn(async (): Promise<unknown> => 0),
    findMany: vi.fn(async (): Promise<unknown> => []),
    findUnique: vi.fn(async (): Promise<unknown> => null),
    findFirst: vi.fn(async (): Promise<unknown> => null),
    groupBy: vi.fn(async (): Promise<unknown> => []),
    create: vi.fn(async ({ data }: any): Promise<unknown> => ({ id: 'new', ...data })),
    update: vi.fn(async ({ where, data }: any): Promise<unknown> => ({ ...where, name: 'School', ...data })),
    upsert: vi.fn(async ({ create, update }: any): Promise<unknown> => ({ id: 'sub', ...create, ...update })),
  });
  const names = [
    'organization', 'user', 'assignment', 'generatedPaper', 'question', 'classroom', 'auditLog', 'session',
    'subscription', 'studentSubmission', 'promptExecution', 'class', 'lessonPlan', 'department', 'questionBank',
  ] as const;
  const db: any = Object.fromEntries(names.map((name) => [name, model()]));
  db.$queryRaw = vi.fn(async () => [{}]);
  db.$transaction = vi.fn(async (work: any) => work(db));
  return { db };
});

vi.mock('../../config/prisma', () => ({ default: db }));
vi.mock('../../services/auth.service', () => ({
  hashPassword: vi.fn(async () => 'hashed'),
  revokeAllUserSessions: vi.fn(),
  generateAccessToken: vi.fn(),
}));
vi.mock('../../config/redis', () => ({ isRedisConnected: () => true }));
vi.mock('../../api/common/cache', async (original) => ({
  ...(await original<typeof import('../../api/common/cache')>()),
  getOrSet: (_key: string, load: () => Promise<unknown>) => load(),
}));
vi.mock('../../queues/generation.queue', () => ({ getGenerationQueue: vi.fn() }));
vi.mock('../../queues/pdf.queue', () => ({ getPdfQueue: vi.fn() }));

import { AdminController } from '../../controllers/admin.controller';
import { getDashboardStats } from '../../controllers/analytics.controller';
import * as SuperAdmin from '../../controllers/super-admin.controller';
import superAdminRouter from '../../routes/super-admin.routes';
import { BillingService } from '../../services/admin/billing.service';

const superAdmin = { id: 'super-1', email: 's@x.test', role: 'SUPER_ADMIN' };

type Handler = (req: Request, res: Response) => unknown;
async function call(handler: Handler, extra: Record<string, unknown> = {}) {
  const res: any = { statusCode: 200 };
  res.status = (code: number) => ((res.statusCode = code), res);
  const answered = new Promise<void>((resolve) => {
    res.json = (body: unknown) => {
      res.body = body;
      resolve();
      return res;
    };
  });
  await handler({ user: superAdmin, params: {}, query: {}, body: {}, headers: {}, ip: '1.1.1.1', ...extra } as any, res);
  await answered;
  return res as { statusCode: number; body: any };
}

const dashboardStats: Handler = (req, res) => {
  const layer = (superAdminRouter as any).stack.find((l: any) => l.route?.path === '/dashboard/stats');
  return layer.route.stack.at(-1).handle(req, res, (err: unknown) => {
    throw err;
  });
};

beforeEach(() => vi.clearAllMocks());

describe('platform figures come from real rows', () => {
  it('counts papers per month from generated papers and leaves the invented fields out', async () => {
    db.generatedPaper.findMany.mockResolvedValueOnce([{ createdAt: new Date() }, { createdAt: new Date() }]);
    db.auditLog.findMany.mockResolvedValue([{ createdAt: new Date(), action: 'LOGIN_FAILED' }]);

    const { body } = await call(SuperAdmin.getPlatformAnalytics);
    const months = body.data.usageTrends;
    expect(months).toHaveLength(6);
    expect(months.map((m: any) => m.papers)).toEqual([0, 0, 0, 0, 0, 2]);
    expect(months[5]).not.toHaveProperty('aiTokensK');
    expect(body.data).not.toHaveProperty('subjectDistribution');
    db.auditLog.findMany.mockResolvedValue([]);
  });

  it('shows six different months on the 31st as well', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 31, 12) });
    try {
      const { body } = await call(SuperAdmin.getPlatformAnalytics);
      expect(body.data.usageTrends.map((m: any) => m.month)).toEqual(['Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the dashboard reports recorded AI calls and tokens, and zero sessions as zero', async () => {
    db.promptExecution.findMany.mockResolvedValueOnce([
      { createdAt: new Date(), tokensPrompt: 1200, tokensCompletion: 300 },
      { createdAt: new Date(), tokensPrompt: 1000, tokensCompletion: 0 },
    ]);
    db.auditLog.findMany.mockResolvedValueOnce([
      { id: 'log', action: 'LOGIN_FAILED', createdAt: new Date(), ipAddress: null, user: null, organization: null },
    ]);

    const { body } = await call(dashboardStats);
    expect(body.data.usageTrends[6]).toMatchObject({ aiRequests: 2, tokenThroughputK: 2.5 });
    expect(body.data.usageTrends[5]).toMatchObject({ aiRequests: 0, tokenThroughputK: 0 });
    expect(body.data.activeSessions).toBe(0);
    expect(db.session.count.mock.calls[0]).toEqual([{ where: { isActive: true, expiresAt: { gt: expect.any(Date) } } }]);
    expect(body.data.recentActivity[0]).toMatchObject({ ipAddress: null, userEmail: null });
  });

  it('system health has neither a made-up uptime percentage nor Node memory labelled as Redis', async () => {
    const { body } = await call(AdminController.getSystemHealth as Handler);
    expect(body.data).toMatchObject({ redisConnected: true, uptimeSeconds: expect.any(Number) });
    expect(body.data).not.toHaveProperty('uptime');
    expect(body.data).not.toHaveProperty('redis');
  });
});

describe('what counts as pending', () => {
  const caller = { user: { id: 'a', role: 'ADMIN', organizationId: 'org', activeOrganizationId: 'org' } };

  it('only assessments sent for approval, not every generated paper', async () => {
    const rows = ['PENDING_APPROVAL', 'COMPLETED', 'COMPLETED', 'PUBLISHED', 'DRAFT'].map((status, i) => ({
      id: `a${i}`, status, title: 'T', createdAt: new Date(), updatedAt: new Date(),
    }));
    db.assignment.findMany.mockResolvedValueOnce(rows).mockResolvedValueOnce([]);
    const { body } = await call(AdminController.getOrgAnalyticsDashboard as Handler, caller);
    expect(body.data.pendingApprovals).toBe(1);
    expect(body.data.assessmentsByStatus).toMatchObject({ PENDING: 1, PENDING_APPROVAL: 1, COMPLETED: 2 });
  });

  it('only submissions that were handed in and are not graded', async () => {
    await call(getDashboardStats as Handler, caller);
    expect(db.studentSubmission.count).toHaveBeenCalledWith({
      where: { organizationId: 'org', status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
    });
  });
});

describe('organizations and plans', () => {
  it('a new organization gets the chosen plan in both places', async () => {
    const res = await call(SuperAdmin.createOrganization, { body: { name: 'School', code: 'S1', plan: 'pro' } });
    expect(res.statusCode).toBe(201);
    expect(db.organization.create.mock.calls[0][0].data.subscriptionPlan).toBe('PRO');
    expect(db.subscription.create.mock.calls[0][0].data).toMatchObject({ organizationId: 'new', plan: 'PRO' });
  });

  it('refuses an unknown plan before anything is written, and starts on FREE without one', async () => {
    const refused = await call(SuperAdmin.createOrganization, { body: { name: 'School', code: 'S1', plan: 'GROWTH' } });
    expect(refused).toMatchObject({ statusCode: 400, body: { success: false, error: expect.stringContaining('Unknown plan') } });
    expect(db.organization.create).not.toHaveBeenCalled();

    await call(SuperAdmin.createOrganization, { body: { name: 'School', code: 'S1' } });
    expect(db.subscription.create.mock.calls[0][0].data.plan).toBe('FREE');
  });

  it('a plan change reaches the organization, and only known fields are written', async () => {
    const res = await call(SuperAdmin.updateOrganizationSubscription, { params: { id: 'org' }, body: { plan: 'ENTERPRISE' } });
    expect(res.body.data.plan).toBe('ENTERPRISE');
    expect(db.organization.update).toHaveBeenCalledWith({ where: { id: 'org' }, data: { subscriptionPlan: 'ENTERPRISE' } });

    await BillingService.updateSubscription('org', { status: 'ACTIVE', organizationId: 'other', id: 'x' } as any);
    expect(db.subscription.upsert.mock.calls[1][0].update).toEqual({ status: 'ACTIVE' });
    expect(db.subscription.upsert.mock.calls[1][0].create.organizationId).toBe('org');
  });

  it.each([
    ['super-admin', SuperAdmin.updateOrganization as Handler],
    ['admin', AdminController.updateOrganization as Handler],
  ])('the %s route returns the one-time password of an administrator added by an update', async (_name, handler) => {
    db.organization.findUnique.mockResolvedValueOnce({ id: 'org', code: 'S1' });
    const added = await call(handler, { params: { id: 'org' }, body: { adminEmail: 'head@school.test' } });
    expect(added.body.data.id).toBe('org');
    expect(added.body.adminTempPassword).toEqual(expect.any(String));
    expect(JSON.stringify(db.user.create.mock.calls)).not.toContain(added.body.adminTempPassword);

    db.organization.findUnique.mockResolvedValueOnce({ id: 'org', code: 'S1' });
    const renamed = await call(handler, { params: { id: 'org' }, body: { name: 'New name' } });
    expect(renamed.body.adminTempPassword).toBeNull();
  });
});
