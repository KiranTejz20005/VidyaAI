import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ───────────────────────── in-memory prisma fake ─────────────────────────
const h = vi.hoisted(() => {
  const state: any = { assignments: [], submissions: [], evaluations: [], revisions: [], users: [] };
  const hooks: { failRevisionKind?: string } = {};
  const notifications: any[] = [];
  return { state, hooks, notifications, sendNotification: { fn: null as any } };
});

const clone = <T,>(v: T): T => structuredClone(v);

function matches(ev: any, where: any): boolean {
  for (const [key, cond] of Object.entries<any>(where ?? {})) {
    if (key === 'id' || key === 'version') {
      if (ev[key] !== cond) return false;
    } else if (key === 'reviewStatus') {
      if (typeof cond === 'string' ? ev.reviewStatus !== cond : ev.reviewStatus === cond.not) return false;
    } else if (key === 'submissionId') {
      if (typeof cond === 'string' ? ev.submissionId !== cond : !cond.in.includes(ev.submissionId)) return false;
    } else if (key === 'publishedAt') {
      if (cond.not === null && ev.publishedAt == null) return false;
    } else if (key === 'NOT') {
      if (!(Array.isArray(ev.flaggedReasons) && ev.flaggedReasons.length > 0)) return false;
    } else if (key === 'submission') {
      const sub = h.state.submissions.find((s: any) => s.id === ev.submissionId);
      if (!sub) return false;
      for (const [k, v] of Object.entries<any>(cond)) if (sub[k] !== v) return false;
    } else {
      throw new Error(`fake prisma: unsupported where key ${key}`);
    }
  }
  return true;
}

function applyData(ev: any, data: any) {
  for (const [k, v] of Object.entries<any>(data)) {
    if (v && typeof v === 'object' && 'increment' in v) ev[k] = (ev[k] ?? 0) + v.increment;
    else ev[k] = v;
  }
  ev.updatedAt = new Date();
}

const withSubmission = (ev: any) => {
  const sub = h.state.submissions.find((s: any) => s.id === ev.submissionId);
  const asg = h.state.assignments.find((a: any) => a.id === sub?.assignmentId);
  return { ...clone(ev), submission: { ...sub, assignment: { title: asg?.title } } };
};

vi.mock('../config/prisma', () => {
  const s = h.state;
  const prisma: any = {
    assignment: {
      findFirst: async ({ where }: any) =>
        s.assignments.find((a: any) => a.id === where.id && (!where.organizationId || a.organizationId === where.organizationId)) ?? null,
    },
    studentSubmission: {
      findFirst: async ({ where }: any) =>
        s.submissions.find((x: any) => x.id === where.id && (!where.organizationId || x.organizationId === where.organizationId)) ?? null,
      update: async ({ where, data }: any) => {
        const x = s.submissions.find((q: any) => q.id === where.id);
        Object.assign(x, data);
        return x;
      },
    },
    user: { findMany: async () => s.users },
    submissionEvaluation: {
      count: async ({ where }: any) => s.evaluations.filter((e: any) => matches(e, where)).length,
      findMany: async ({ where, orderBy, skip = 0, take }: any) => {
        let rows = s.evaluations.filter((e: any) => matches(e, where));
        if (orderBy && Array.isArray(orderBy)) {
          rows = [...rows].sort((a: any, b: any) => {
            const ac = a.aiConfidence, bc = b.aiConfidence;
            if (ac == null && bc != null) return -1;
            if (bc == null && ac != null) return 1;
            if (ac != null && bc != null && ac !== bc) return ac - bc;
            return a.id.localeCompare(b.id);
          });
        } else if (orderBy?.publishedAt) {
          rows = [...rows].sort((a: any, b: any) => +b.publishedAt - +a.publishedAt);
        }
        return rows.slice(skip, take ? skip + take : undefined).map(withSubmission);
      },
      findFirst: async ({ where }: any) => {
        const e = s.evaluations.find((q: any) => matches(q, where));
        return e ? withSubmission(e) : null;
      },
      findUniqueOrThrow: async ({ where }: any) => clone(s.evaluations.find((e: any) => e.id === where.id)),
      updateMany: async ({ where, data }: any) => {
        const rows = s.evaluations.filter((e: any) => matches(e, where));
        rows.forEach((e: any) => applyData(e, data));
        return { count: rows.length };
      },
    },
    evaluationRevision: {
      create: async ({ data }: any) => {
        if (h.hooks.failRevisionKind && data.kind === h.hooks.failRevisionKind) throw new Error('revision boom');
        s.revisions.push({ id: `rev-${s.revisions.length + 1}`, ...clone(data), createdAt: new Date() });
      },
    },
    $transaction: async (fn: any) => {
      const before = clone({ e: s.evaluations, r: s.revisions, sub: s.submissions });
      try {
        return await fn(prisma);
      } catch (err) {
        s.evaluations.splice(0, s.evaluations.length, ...before.e);
        s.revisions.splice(0, s.revisions.length, ...before.r);
        s.submissions.splice(0, s.submissions.length, ...before.sub);
        throw err;
      }
    },
  };
  return { default: prisma };
});

vi.mock('../services/notification.service', () => ({
  sendNotification: (...a: any[]) => h.sendNotification.fn(...a),
}));
vi.mock('../services/audit.service', () => ({ AuditService: { logAuditEvent: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('../middlewares/auth.middleware', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const raw = req.headers['x-test-user'];
    if (!raw) return res.status(401).json({ success: false });
    req.user = JSON.parse(String(raw));
    next();
  },
  requireOrganizationScope: () => (_req: any, _res: any, next: any) => next(),
}));

import reviewRouter from '../api/grading/review.routes';
import { errorMiddleware } from '../middlewares/error.middleware';
import { computeReviewMetrics } from '../services/grading-review.service';

const ORG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const A1 = '11111111-1111-4111-8111-111111111111';
const B1 = '22222222-2222-4222-8222-222222222222';
const SUB1 = '33333333-3333-4333-8333-333333333331';
const SUB2 = '33333333-3333-4333-8333-333333333332';
const SUB3 = '33333333-3333-4333-8333-333333333333';
const SUBB = '33333333-3333-4333-8333-33333333333b';

const T1 = { id: 't1', role: 'TEACHER', organizationId: ORG_A };
const T2 = { id: 't2', role: 'TEACHER', organizationId: ORG_A };
const TB = { id: 'tb', role: 'TEACHER', organizationId: ORG_B };
const ADMIN = { id: 'adm', role: 'ADMIN', organizationId: ORG_A };
const S1 = { id: 's1', role: 'STUDENT', organizationId: ORG_A };
const S2 = { id: 's2', role: 'STUDENT', organizationId: ORG_A };
const S1_OTHER_ORG = { id: 's1', role: 'STUDENT', organizationId: ORG_B };

const app = express();
app.use(express.json());
app.use('/api/grading/review', reviewRouter);
app.use(errorMiddleware);

const as = (user: object) => ({ 'x-test-user': JSON.stringify(user) });
const base = '/api/grading/review';

const crit = (id: string, score: number, max: number) => ({
  criterionId: id,
  criterionName: id,
  score,
  maxScore: max,
  explanation: `AI says ${id}`,
});

function makeEval(over: Record<string, any>) {
  return {
    id: over.id,
    submissionId: over.submissionId,
    score: 7,
    totalMarks: 10,
    generalFeedback: 'ai general',
    teacherFeedback: null,
    criteriaGrades: [crit('c1', 4, 5), crit('c2', 3, 5)],
    aiScore: 7,
    aiCriteriaGrades: [crit('c1', 4, 5), crit('c2', 3, 5)],
    aiConfidence: 0.9,
    flaggedReasons: [],
    aiEvaluatedAt: new Date('2026-01-01T10:00:00Z'),
    reviewStatus: 'PENDING_REVIEW',
    version: 1,
    isOverridden: false,
    reviewedAt: null,
    publishedAt: null,
    overrideReason: 'INTERNAL REASON',
    ...over,
  };
}

beforeEach(() => {
  const s = h.state;
  s.assignments = [
    { id: A1, organizationId: ORG_A, createdById: 't1', title: 'Physics Midterm' },
    { id: B1, organizationId: ORG_B, createdById: 'tb', title: 'Org B exam' },
  ];
  s.submissions = [
    { id: SUB1, assignmentId: A1, studentId: 's1', organizationId: ORG_A, status: 'UNDER_REVIEW' },
    { id: SUB2, assignmentId: A1, studentId: 's2', organizationId: ORG_A, status: 'GRADED' },
    { id: SUB3, assignmentId: A1, studentId: 's3', organizationId: ORG_A, status: 'GRADED' },
    { id: SUBB, assignmentId: B1, studentId: 's1', organizationId: ORG_B, status: 'GRADED' },
  ];
  s.users = [
    { id: 's1', firstName: 'Asha', lastName: 'Rao' },
    { id: 's2', firstName: 'Ben', lastName: 'Lee' },
  ];
  s.evaluations = [
    makeEval({ id: 'e1', submissionId: SUB1, aiConfidence: 0.4, flaggedReasons: ['Handwriting low'] }),
    makeEval({ id: 'e2', submissionId: SUB2, aiConfidence: 0.9 }),
    makeEval({ id: 'e3', submissionId: SUB3, aiConfidence: 0.7 }),
    makeEval({ id: 'eb', submissionId: SUBB, aiConfidence: 0.1 }),
  ];
  s.revisions = [];
  h.hooks.failRevisionKind = undefined;
  h.notifications.length = 0;
  h.sendNotification.fn = vi.fn(async (p: any) => {
    h.notifications.push(p);
  });
});

const evalOf = (id: string) => h.state.evaluations.find((e: any) => e.id === id);

// ───────────────────────── queue ─────────────────────────
describe('GET review queue', () => {
  it('sorts lowest confidence first and filters by status', async () => {
    const res = await request(app).get(`${base}/assessments/${A1}/queue`).set(as(T1));
    expect(res.status).toBe(200);
    expect(res.body.data.map((r: any) => r.submissionId)).toEqual([SUB1, SUB3, SUB2]);
    expect(res.body.data[0]).toMatchObject({ aiConfidence: 0.4, flaggedReasons: ['Handwriting low'], studentName: 'Asha Rao', version: 1 });
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 25, total: 3 });

    evalOf('e2').reviewStatus = 'APPROVED';
    const approved = await request(app).get(`${base}/assessments/${A1}/queue?status=APPROVED`).set(as(T1));
    expect(approved.body.data.map((r: any) => r.submissionId)).toEqual([SUB2]);
    const all = await request(app).get(`${base}/assessments/${A1}/queue?status=ALL`).set(as(T1));
    expect(all.body.meta.total).toBe(3);
  });

  it('paginates and supports flaggedOnly', async () => {
    const p2 = await request(app).get(`${base}/assessments/${A1}/queue?pageSize=2&page=2`).set(as(T1));
    expect(p2.body.data.map((r: any) => r.submissionId)).toEqual([SUB2]);
    expect(p2.body.meta).toMatchObject({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    const flagged = await request(app).get(`${base}/assessments/${A1}/queue?flaggedOnly=true`).set(as(T1));
    expect(flagged.body.data.map((r: any) => r.submissionId)).toEqual([SUB1]);
  });

  it('rejects invalid query values', async () => {
    const res = await request(app).get(`${base}/assessments/${A1}/queue?pageSize=1000`).set(as(T1));
    expect(res.status).toBe(400);
  });

  it('never leaks another tenant (404) and enforces ownership (403)', async () => {
    expect((await request(app).get(`${base}/assessments/${A1}/queue`).set(as(TB))).status).toBe(404);
    expect((await request(app).get(`${base}/assessments/${B1}/queue`).set(as(T1))).status).toBe(404);
    expect((await request(app).get(`${base}/assessments/${A1}/queue`).set(as(T2))).status).toBe(403);
    expect((await request(app).get(`${base}/assessments/${A1}/queue`).set(as(ADMIN))).status).toBe(200);
  });

  it('requires staff role and authentication', async () => {
    expect((await request(app).get(`${base}/assessments/${A1}/queue`).set(as(S1))).status).toBe(403);
    expect((await request(app).get(`${base}/assessments/${A1}/queue`)).status).toBe(401);
  });
});

// ───────────────────────── override ─────────────────────────
describe('PATCH criteria override', () => {
  const patch = (user: object, sub: string, body: object) =>
    request(app).patch(`${base}/submissions/${sub}/criteria`).set(as(user)).send(body);

  it('edits criteria, recomputes the total, keeps the AI original and writes a revision', async () => {
    const res = await patch(T1, SUB2, {
      expectedVersion: 1,
      reason: 'Missed a step',
      criteria: [{ criterionId: 'c1', score: 5, comment: 'Full marks, good' }, { criterionId: 'c2', score: 2 }],
    });
    expect(res.status).toBe(200);
    const ev = evalOf('e2');
    expect(ev.score).toBe(7);
    expect(ev.criteriaGrades[0]).toMatchObject({ score: 5, teacherComment: 'Full marks, good' });
    expect(ev.aiScore).toBe(7);
    expect(ev.aiCriteriaGrades[0].score).toBe(4);
    expect(ev.isOverridden).toBe(true);
    expect(ev.version).toBe(2);
    expect(ev.reviewStatus).toBe('PENDING_REVIEW');
    expect(h.state.revisions).toHaveLength(1);
    expect(h.state.revisions[0]).toMatchObject({ kind: 'OVERRIDE', actorId: 't1', fromVersion: 1, toVersion: 2 });
    expect(h.state.revisions[0].before.criteriaGrades[0].score).toBe(4);
    expect(h.state.revisions[0].after.score).toBe(7);
  });

  it('recomputes a changed total', async () => {
    await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c2', score: 5 }] });
    expect(evalOf('e2').score).toBe(9);
    expect(evalOf('e2').aiScore).toBe(7);
  });

  it('rejects a score above the criterion maximum, negatives and unknown criteria', async () => {
    expect((await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: 5.5 }] })).status).toBe(400);
    expect((await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: -1 }] })).status).toBe(400);
    expect((await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'nope', score: 1 }] })).status).toBe(400);
    expect((await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1' }] })).status).toBe(400);
    expect(h.state.revisions).toHaveLength(0);
    expect(evalOf('e2').version).toBe(1);
  });

  it('409s on a stale expectedVersion with the current version', async () => {
    evalOf('e2').version = 3;
    const res = await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: 1 }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('VERSION_CONFLICT');
  });

  it('lets exactly one of two concurrent edits at the same version win', async () => {
    const [a, b] = await Promise.all([
      patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: 1 }] }),
      patch(ADMIN, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: 2 }] }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(evalOf('e2').version).toBe(2);
    expect(h.state.revisions).toHaveLength(1);
  });

  it('does not allow editing a published result', async () => {
    Object.assign(evalOf('e2'), { reviewStatus: 'PUBLISHED', publishedAt: new Date() });
    const res = await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: 1 }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALREADY_PUBLISHED');
  });

  it('is tenant/ownership/role protected (IDOR)', async () => {
    const body = { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: 1 }] };
    expect((await patch(TB, SUB2, body)).status).toBe(404);
    expect((await patch(T1, SUBB, body)).status).toBe(404);
    expect((await patch(T2, SUB2, body)).status).toBe(403);
    expect((await patch(S1, SUB1, body)).status).toBe(403);
    expect(h.state.revisions).toHaveLength(0);
    expect(evalOf('e2').score).toBe(7);
    expect(evalOf('eb').version).toBe(1);
  });

  it('preserves the original for legacy rows that lack ai snapshot', async () => {
    Object.assign(evalOf('e2'), { aiScore: null, aiCriteriaGrades: null });
    await patch(T1, SUB2, { expectedVersion: 1, criteria: [{ criterionId: 'c1', score: 5 }] });
    expect(evalOf('e2').aiScore).toBe(7);
    expect(evalOf('e2').aiCriteriaGrades[0].score).toBe(4);
  });
});

// ───────────────────────── approve ─────────────────────────
describe('approve', () => {
  it('approves a single evaluation and is idempotent', async () => {
    const r1 = await request(app).post(`${base}/submissions/${SUB1}/approve`).set(as(T1)).send({});
    expect(r1.status).toBe(200);
    expect(r1.body.data.approved).toEqual([SUB1]);
    expect(evalOf('e1')).toMatchObject({ reviewStatus: 'APPROVED', reviewedBy: 't1', version: 2 });
    const r2 = await request(app).post(`${base}/submissions/${SUB1}/approve`).set(as(T1)).send({});
    expect(r2.body.data.alreadyApproved).toEqual([SUB1]);
    expect(evalOf('e1').version).toBe(2);
    expect(h.state.revisions.filter((r: any) => r.kind === 'APPROVE')).toHaveLength(1);
  });

  it('409s on a stale expectedVersion', async () => {
    const res = await request(app).post(`${base}/submissions/${SUB1}/approve`).set(as(T1)).send({ expectedVersion: 9 });
    expect(res.status).toBe(409);
    expect(evalOf('e1').reviewStatus).toBe('PENDING_REVIEW');
  });

  it('bulk approve skips flagged by default, unknown and cross-tenant ids', async () => {
    const res = await request(app)
      .post(`${base}/assessments/${A1}/approve`)
      .set(as(T1))
      .send({ submissionIds: [SUB1, SUB2, SUBB] });
    expect(res.status).toBe(200);
    expect(res.body.data.approved).toEqual([SUB2]);
    expect(res.body.data.skipped).toEqual(
      expect.arrayContaining([
        { submissionId: SUB1, reason: 'FLAGGED_NEEDS_REVIEW' },
        { submissionId: SUBB, reason: 'NOT_FOUND' },
      ]),
    );
    expect(evalOf('eb').reviewStatus).toBe('PENDING_REVIEW');
    const forced = await request(app)
      .post(`${base}/assessments/${A1}/approve`)
      .set(as(T1))
      .send({ submissionIds: [SUB1], skipFlagged: false });
    expect(forced.body.data.approved).toEqual([SUB1]);
  });

  it('blocks other tenants, non-owners and students', async () => {
    const body = { submissionIds: [SUB2] };
    expect((await request(app).post(`${base}/assessments/${A1}/approve`).set(as(TB)).send(body)).status).toBe(404);
    expect((await request(app).post(`${base}/assessments/${A1}/approve`).set(as(T2)).send(body)).status).toBe(403);
    expect((await request(app).post(`${base}/assessments/${A1}/approve`).set(as(S1)).send(body)).status).toBe(403);
    expect((await request(app).post(`${base}/submissions/${SUBB}/approve`).set(as(T1)).send({})).status).toBe(404);
    expect(evalOf('e2').reviewStatus).toBe('PENDING_REVIEW');
  });

  it('validates bulk body', async () => {
    expect((await request(app).post(`${base}/assessments/${A1}/approve`).set(as(T1)).send({ submissionIds: [] })).status).toBe(400);
    expect((await request(app).post(`${base}/assessments/${A1}/approve`).set(as(T1)).send({ submissionIds: ['x'] })).status).toBe(400);
  });
});

// ───────────────────────── publish ─────────────────────────
describe('publish', () => {
  const approveAll = () => h.state.evaluations.forEach((e: any) => { if (e.id !== 'eb') e.reviewStatus = 'APPROVED'; });

  it('publishes only approved evaluations, sets publishedAt, status and notifies once', async () => {
    evalOf('e2').reviewStatus = 'APPROVED';
    const res = await request(app).post(`${base}/assessments/${A1}/publish`).set(as(T1)).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.published).toEqual([SUB2]);
    expect(res.body.data.blocked).toEqual(expect.arrayContaining([{ submissionId: SUB1, reason: 'NOT_APPROVED' }]));
    expect(evalOf('e2').publishedAt).toBeInstanceOf(Date);
    expect(evalOf('e2').reviewStatus).toBe('PUBLISHED');
    expect(evalOf('e1').reviewStatus).toBe('PENDING_REVIEW');
    expect(h.state.submissions.find((x: any) => x.id === SUB2).status).toBe('RESULT_PUBLISHED');
    expect(h.notifications).toHaveLength(1);
    expect(h.notifications[0]).toMatchObject({ userId: 's2', organizationId: ORG_A, type: 'GRADE_PUBLISHED' });
    expect(h.state.revisions.filter((r: any) => r.kind === 'PUBLISH')).toHaveLength(1);
  });

  it('is idempotent: re-publishing does not re-notify or move publishedAt', async () => {
    approveAll();
    await request(app).post(`${base}/assessments/${A1}/publish`).set(as(T1)).send({});
    const stamp = evalOf('e2').publishedAt;
    expect(h.notifications).toHaveLength(3);
    const again = await request(app).post(`${base}/assessments/${A1}/publish`).set(as(T1)).send({});
    expect(again.status).toBe(200);
    expect(again.body.data.published).toEqual([]);
    expect(again.body.data.alreadyPublished).toHaveLength(3);
    expect(h.notifications).toHaveLength(3);
    expect(evalOf('e2').publishedAt).toBe(stamp);
  });

  it('two concurrent publishes notify the student exactly once', async () => {
    evalOf('e2').reviewStatus = 'APPROVED';
    const [a, b] = await Promise.all([
      request(app).post(`${base}/submissions/${SUB2}/publish`).set(as(T1)).send({}),
      request(app).post(`${base}/submissions/${SUB2}/publish`).set(as(ADMIN)).send({}),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(h.notifications).toHaveLength(1);
    expect(h.state.revisions.filter((r: any) => r.kind === 'PUBLISH')).toHaveLength(1);
    expect(evalOf('e2').version).toBe(2);
  });

  it('single publish of an unapproved evaluation is 422 unless forced', async () => {
    const blocked = await request(app).post(`${base}/submissions/${SUB1}/publish`).set(as(T1)).send({});
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('NOT_APPROVED');
    expect(evalOf('e1').reviewStatus).toBe('PENDING_REVIEW');
    const forced = await request(app).post(`${base}/submissions/${SUB1}/publish`).set(as(T1)).send({ force: true });
    expect(forced.status).toBe(200);
    expect(evalOf('e1')).toMatchObject({ reviewStatus: 'PUBLISHED', publishedBy: 't1', reviewedBy: 't1' });
    expect(h.state.revisions.find((r: any) => r.kind === 'PUBLISH').reason).toMatch(/force/i);
  });

  it('is atomic: a failure mid-publish leaves nothing published and sends no notification', async () => {
    approveAll();
    h.hooks.failRevisionKind = 'PUBLISH';
    const res = await request(app).post(`${base}/assessments/${A1}/publish`).set(as(T1)).send({});
    expect(res.status).toBe(500);
    expect(h.state.evaluations.every((e: any) => e.reviewStatus !== 'PUBLISHED')).toBe(true);
    expect(h.state.submissions.every((x: any) => x.status !== 'RESULT_PUBLISHED')).toBe(true);
    expect(h.notifications).toHaveLength(0);
  });

  it('a notification failure does not undo the publish', async () => {
    evalOf('e2').reviewStatus = 'APPROVED';
    h.sendNotification.fn = vi.fn().mockRejectedValue(new Error('smtp down'));
    const res = await request(app).post(`${base}/submissions/${SUB2}/publish`).set(as(T1)).send({});
    expect(res.status).toBe(200);
    expect(evalOf('e2').reviewStatus).toBe('PUBLISHED');
  });

  it('is tenant/ownership/role protected', async () => {
    approveAll();
    expect((await request(app).post(`${base}/assessments/${A1}/publish`).set(as(TB)).send({})).status).toBe(404);
    expect((await request(app).post(`${base}/assessments/${A1}/publish`).set(as(T2)).send({})).status).toBe(403);
    expect((await request(app).post(`${base}/assessments/${A1}/publish`).set(as(S1)).send({})).status).toBe(403);
    expect((await request(app).post(`${base}/submissions/${SUBB}/publish`).set(as(T1)).send({ force: true })).status).toBe(404);
    expect(h.state.evaluations.every((e: any) => e.reviewStatus !== 'PUBLISHED')).toBe(true);
    expect(h.notifications).toHaveLength(0);
  });
});

// ───────────────────────── student reads ─────────────────────────
describe('student results', () => {
  beforeEach(() => {
    Object.assign(evalOf('e1'), { reviewStatus: 'PUBLISHED', publishedAt: new Date('2026-02-01'), teacherFeedback: 'Nice work' });
    evalOf('e1').criteriaGrades[0].teacherComment = 'Great';
  });

  it('returns own published result with per-criterion feedback and no internal fields', async () => {
    const res = await request(app).get(`${base}/my-results/${SUB1}`).set(as(S1));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ submissionId: SUB1, score: 7, totalMarks: 10, feedback: 'Nice work', assignmentTitle: 'Physics Midterm' });
    expect(res.body.data.criteria[0]).toEqual({ criterionId: 'c1', criterionName: 'c1', score: 4, maxScore: 5, feedback: 'Great' });
    expect(res.body.data.criteria[1].feedback).toBe('AI says c2');
    const json = JSON.stringify(res.body);
    for (const leak of ['aiScore', 'aiConfidence', 'flaggedReasons', 'aiCriteriaGrades', 'INTERNAL REASON', 'overrideReason', 'revision']) {
      expect(json).not.toContain(leak);
    }
  });

  it('hides unpublished (AI draft / approved) results', async () => {
    expect((await request(app).get(`${base}/my-results/${SUB2}`).set(as(S2))).status).toBe(404);
    evalOf('e2').reviewStatus = 'APPROVED';
    expect((await request(app).get(`${base}/my-results/${SUB2}`).set(as(S2))).status).toBe(404);
    const list = await request(app).get(`${base}/my-results`).set(as(S2));
    expect(list.body.data).toEqual([]);
  });

  it('does not expose another student result or another tenant (IDOR)', async () => {
    expect((await request(app).get(`${base}/my-results/${SUB1}`).set(as(S2))).status).toBe(404);
    expect((await request(app).get(`${base}/my-results/${SUB1}`).set(as(S1_OTHER_ORG))).status).toBe(404);
    const list = await request(app).get(`${base}/my-results`).set(as(S2));
    expect(list.body.data).toEqual([]);
  });

  it('lists only the caller own published results', async () => {
    const list = await request(app).get(`${base}/my-results`).set(as(S1));
    expect(list.status).toBe(200);
    expect(list.body.data.map((r: any) => r.submissionId)).toEqual([SUB1]);
    expect(list.body.meta.total).toBe(1);
  });

  it('is student-only', async () => {
    expect((await request(app).get(`${base}/my-results`).set(as(T1))).status).toBe(403);
    expect((await request(app).get(`${base}/my-results`)).status).toBe(401);
  });

  it('treats a PUBLISHED status without publishedAt as unpublished', async () => {
    evalOf('e1').publishedAt = null;
    expect((await request(app).get(`${base}/my-results/${SUB1}`).set(as(S1))).status).toBe(404);
  });
});

// ───────────────────────── metrics ─────────────────────────
describe('review metrics', () => {
  const row = (o: any) => ({
    score: 7, totalMarks: 10, aiScore: 7, isOverridden: false, reviewStatus: 'APPROVED',
    aiEvaluatedAt: new Date('2026-01-01T10:00:00Z'), reviewedAt: new Date('2026-01-01T10:10:00Z'), ...o,
  });

  it('computes acceptance rate, mean abs delta and review time', () => {
    const m = computeReviewMetrics([
      row({}),
      row({ score: 9, isOverridden: true }),
      row({ score: 4, isOverridden: true, reviewStatus: 'PUBLISHED', reviewedAt: new Date('2026-01-01T10:20:00Z') }),
      row({ reviewStatus: 'PENDING_REVIEW', reviewedAt: null }),
    ]);
    expect(m).toMatchObject({ evaluated: 4, reviewed: 3, published: 1, acceptedUnchanged: 1 });
    expect(m.acceptedUnchangedPct).toBe(33.33);
    expect(m.meanAbsDelta).toBe(1.67);
    expect(m.meanAbsDeltaPct).toBe(16.67);
    expect(m.avgReviewMinutes).toBe(13.33);
  });

  it('returns nulls with no reviewed data and ignores rows lacking an AI snapshot', () => {
    expect(computeReviewMetrics([]).acceptedUnchangedPct).toBeNull();
    expect(computeReviewMetrics([row({ aiScore: null })]).acceptedUnchangedPct).toBeNull();
  });

  it('is served per assessment with tenant checks', async () => {
    const ok = await request(app).get(`${base}/assessments/${A1}/metrics`).set(as(T1));
    expect(ok.status).toBe(200);
    expect(ok.body.data.evaluated).toBe(3);
    expect((await request(app).get(`${base}/assessments/${A1}/metrics`).set(as(TB))).status).toBe(404);
    expect((await request(app).get(`${base}/assessments/${A1}/metrics`).set(as(S1))).status).toBe(403);
  });
});
