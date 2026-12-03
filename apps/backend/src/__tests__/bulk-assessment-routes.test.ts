import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

const m = vi.hoisted(() => ({
  roles: [] as string[][],
  authenticate: vi.fn((_q: unknown, _s: unknown, next: () => void) => next()),
  orgScope: vi.fn((_q: unknown, _s: unknown, next: () => void) => next()),
  jobFindFirst: vi.fn(),
  itemFindMany: vi.fn(),
  assertCanGrade: vi.fn(),
  cancel: vi.fn(),
  retry: vi.fn(),
}));

vi.mock('../middlewares/auth.middleware', () => ({
  authenticate: m.authenticate,
  requireOrganizationScope: () => m.orgScope,
}));
vi.mock('../security/role.middleware', () => ({
  requireRole: (...roles: string[]) => {
    m.roles.push(roles);
    return (_q: unknown, _s: unknown, next: () => void) => next();
  },
}));
vi.mock('../middlewares/validate.middleware', () => ({ validate: () => (_q: unknown, _s: unknown, next: () => void) => next() }));
vi.mock('../config/prisma', () => ({
  default: {
    bulkAssessmentJob: { findFirst: (...a: unknown[]) => m.jobFindFirst(...a), findMany: vi.fn() },
    bulkAssessmentItem: { findMany: (...a: unknown[]) => m.itemFindMany(...a) },
  },
}));
vi.mock('../security/assignment-access', async () => {
  class AccessDeniedError extends Error {}
  class NotFoundError extends Error {}
  return { AccessDeniedError, NotFoundError, assertCanGradeAssignment: (...a: unknown[]) => m.assertCanGrade(...a) };
});
vi.mock('../services/audit.service', () => ({ AuditService: { logAuditEvent: vi.fn() } }));
vi.mock('../services/bulk-assessment.service', async () => {
  class BulkJobError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  return {
    BulkJobError,
    requestCancelBulkJob: (...a: unknown[]) => m.cancel(...a),
    retryBulkSubmission: (...a: unknown[]) => m.retry(...a),
  };
});

import router from '../api/bulk-assessment/routes';
import { getBulkJob, cancelBulkJob, retryBulkSubmissionHandler } from '../api/bulk-assessment/controller';
import { AccessDeniedError } from '../security/assignment-access';
import { BulkJobError } from '../services/bulk-assessment.service';

const mkRes = () => {
  const res = { status: vi.fn(), json: vi.fn() } as unknown as Response & { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> };
  res.status.mockReturnValue(res);
  return res;
};
const mkReq = (params: Record<string, string> = {}): Request =>
  ({
    params,
    query: {},
    user: { id: 'u1', role: 'TEACHER', organizationId: 'org-1' },
    authScope: { organizationId: 'org-1' },
  }) as unknown as Request;

const row = {
  id: 'j1', assignmentId: 'a1', organizationId: 'org-1', status: 'PROCESSING', total: 3, succeeded: 1, failed: 0,
  pending: 2, awaitingReview: 1, cancelled: 0, progress: 33.3, cancelRequested: false, force: false, error: null,
  startedAt: null, completedAt: null, createdAt: new Date(), updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  m.assertCanGrade.mockResolvedValue({});
});

describe('bulk-assessment routes wiring', () => {
  it('requires authentication, org scope and a staff role (no STUDENT)', () => {
    expect(router.stack.some((l) => l.handle === m.authenticate)).toBe(true);
    expect(router.stack.some((l) => l.handle === m.orgScope)).toBe(true);
    expect(m.roles).toHaveLength(1);
    expect(m.roles[0]).toEqual(['TEACHER', 'FACULTY', 'ADMIN', 'SUPER_ADMIN']);
    expect(m.roles[0]).not.toContain('STUDENT');
  });

  it('exposes status, list, cancel and per-submission retry', () => {
    const routes = router.stack.filter((l) => l.route).map((l) => `${Object.keys((l.route as unknown as { methods: object }).methods)[0]} ${(l.route as unknown as { path: string }).path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        'get /jobs',
        'get /jobs/:jobId',
        'post /jobs/:jobId/cancel',
        'post /jobs/:jobId/submissions/:submissionId/retry',
      ]),
    );
  });
});

describe('GET job status', () => {
  it('returns progress, counts and per-submission states scoped to the caller org', async () => {
    m.jobFindFirst.mockResolvedValue(row);
    m.itemFindMany.mockResolvedValue([{ submissionId: 's1', status: 'NEEDS_REVIEW', reasonCodes: ['LOW_OCR_CONFIDENCE'] }]);
    const res = mkRes();
    await getBulkJob(mkReq({ jobId: 'j1' }), res);
    expect(m.jobFindFirst.mock.calls[0][0].where).toEqual({ id: 'j1', organizationId: 'org-1' });
    const body = res.json.mock.calls[0][0];
    expect(body.data).toMatchObject({
      id: 'j1',
      status: 'PROCESSING',
      progress: 33.3,
      counts: { total: 3, succeeded: 1, pending: 2, awaitingReview: 1 },
    });
    expect(body.data.submissions[0]).toMatchObject({ submissionId: 's1', status: 'NEEDS_REVIEW' });
  });

  it('404s for a job in another organization', async () => {
    m.jobFindFirst.mockResolvedValue(null);
    await expect(getBulkJob(mkReq({ jobId: 'j1' }), mkRes())).rejects.toMatchObject({ statusCode: 404 });
  });

  it('403s when the caller may not grade the assignment', async () => {
    m.jobFindFirst.mockResolvedValue(row);
    m.assertCanGrade.mockRejectedValue(new AccessDeniedError('nope'));
    await expect(getBulkJob(mkReq({ jobId: 'j1' }), mkRes())).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('cancel / retry handlers', () => {
  it('cancel returns 202 with the updated job', async () => {
    m.jobFindFirst.mockResolvedValue(row);
    m.cancel.mockResolvedValue({ ...row, status: 'CANCELLING', cancelRequested: true });
    const res = mkRes();
    await cancelBulkJob(mkReq({ jobId: 'j1' }), res);
    expect(m.cancel).toHaveBeenCalledWith('j1', 'org-1');
    expect(res.status).toHaveBeenCalledWith(202);
  });

  it('maps service conflicts to 409', async () => {
    m.jobFindFirst.mockResolvedValue(row);
    m.cancel.mockRejectedValue(new BulkJobError(409, 'Job already completed'));
    await expect(cancelBulkJob(mkReq({ jobId: 'j1' }), mkRes())).rejects.toMatchObject({ statusCode: 409 });
    m.retry.mockRejectedValue(new BulkJobError(409, 'not failed'));
    await expect(
      retryBulkSubmissionHandler(mkReq({ jobId: 'j1', submissionId: 's1' }), mkRes()),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('retry returns 202 with the new runNo', async () => {
    m.jobFindFirst.mockResolvedValue(row);
    m.retry.mockResolvedValue({ jobId: 'j1', submissionId: 's1', runNo: 1 });
    const res = mkRes();
    await retryBulkSubmissionHandler(mkReq({ jobId: 'j1', submissionId: 's1' }), res);
    expect(m.retry).toHaveBeenCalledWith('j1', 's1', 'org-1');
    expect(res.status).toHaveBeenCalledWith(202);
  });
});

// keep NextFunction import used for type parity with other route tests
export type _Unused = NextFunction;
