import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  jobFindUnique: vi.fn(),
  jobFindFirst: vi.fn(),
  jobFindMany: vi.fn(),
  jobCreate: vi.fn(),
  jobUpdate: vi.fn(),
  jobUpdateMany: vi.fn(),
  itemFindUnique: vi.fn(),
  itemFindMany: vi.fn(),
  itemUpdateMany: vi.fn(),
  itemGroupBy: vi.fn(),
  queueAdd: vi.fn(),
  queueGetJob: vi.fn(),
}));

vi.mock('../config/redis', () => ({ getBullRedisClient: vi.fn(() => ({})) }));
vi.mock('../utils/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock('../config/prisma', () => ({
  default: {
    bulkAssessmentJob: {
      findUnique: (...a: unknown[]) => m.jobFindUnique(...a),
      findFirst: (...a: unknown[]) => m.jobFindFirst(...a),
      findMany: (...a: unknown[]) => m.jobFindMany(...a),
      create: (...a: unknown[]) => m.jobCreate(...a),
      update: (...a: unknown[]) => m.jobUpdate(...a),
      updateMany: (...a: unknown[]) => m.jobUpdateMany(...a),
    },
    bulkAssessmentItem: {
      findUnique: (...a: unknown[]) => m.itemFindUnique(...a),
      findMany: (...a: unknown[]) => m.itemFindMany(...a),
      updateMany: (...a: unknown[]) => m.itemUpdateMany(...a),
      groupBy: (...a: unknown[]) => m.itemGroupBy(...a),
    },
    submissionEvaluation: { findUnique: vi.fn() },
    extractedAnswer: { findMany: vi.fn() },
  },
}));
vi.mock('../queues/assessment.queue', async (orig) => {
  const actual = await orig<typeof import('../queues/assessment.queue')>();
  return { ...actual, getAssessmentQueue: () => ({ add: m.queueAdd, getJob: m.queueGetJob }) };
});

import {
  BulkJobError,
  deriveJobState,
  deriveReviewReasons,
  reconcileStuckBulkJobs,
  refreshBulkJobCounters,
  requestCancelBulkJob,
  retryBulkSubmission,
  startBulkAssessmentRun,
  toItemCounts,
  type ItemCounts,
} from '../services/bulk-assessment.service';

const counts = (o: Partial<ItemCounts>): ItemCounts => ({
  total: 0, queued: 0, running: 0, succeeded: 0, needsReview: 0, failed: 0, cancelled: 0, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.jobUpdate.mockResolvedValue({});
  m.jobUpdateMany.mockResolvedValue({ count: 1 });
  m.itemUpdateMany.mockResolvedValue({ count: 1 });
  m.queueAdd.mockResolvedValue({});
  m.queueGetJob.mockResolvedValue(null);
});

describe('deriveJobState', () => {
  it('is QUEUED until something settles, then PROCESSING', () => {
    expect(deriveJobState(counts({ total: 3, queued: 3 }), false).status).toBe('QUEUED');
    expect(deriveJobState(counts({ total: 3, queued: 1, running: 1, succeeded: 1 }), false).status).toBe('PROCESSING');
  });

  it('COMPLETED when nothing pending, FAILED only when every item failed', () => {
    const done = deriveJobState(counts({ total: 3, succeeded: 2, failed: 1 }), false);
    expect(done).toMatchObject({ status: 'COMPLETED', progress: 100, pending: 0, done: true });
    expect(deriveJobState(counts({ total: 2, failed: 2 }), false).status).toBe('FAILED');
  });

  it('counts needs-review as succeeded and reports awaiting-review separately', () => {
    const s = deriveJobState(counts({ total: 4, succeeded: 1, needsReview: 2, failed: 1 }), false);
    expect(s.succeeded).toBe(3);
  });

  it('CANCELLING while work is in flight, CANCELLED once drained', () => {
    expect(deriveJobState(counts({ total: 3, running: 1, cancelled: 2 }), true).status).toBe('CANCELLING');
    expect(deriveJobState(counts({ total: 3, succeeded: 1, cancelled: 2 }), true).status).toBe('CANCELLED');
  });

  it('computes progress from settled items', () => {
    expect(deriveJobState(counts({ total: 4, queued: 2, succeeded: 2 }), false).progress).toBe(50);
  });

  it('toItemCounts folds groupBy rows', () => {
    const c = toItemCounts([
      { status: 'QUEUED', _count: { _all: 2 } },
      { status: 'NEEDS_REVIEW', _count: { _all: 1 } },
      { status: 'FAILED', _count: { _all: 3 } },
    ]);
    expect(c).toMatchObject({ total: 6, queued: 2, needsReview: 1, failed: 3 });
  });
});

describe('refreshBulkJobCounters', () => {
  it('writes counters derived from items (not a read-modify-write of the job row)', async () => {
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: false, status: 'PROCESSING' });
    m.itemGroupBy.mockResolvedValue([
      { status: 'SUCCEEDED', _count: { _all: 2 } },
      { status: 'NEEDS_REVIEW', _count: { _all: 1 } },
      { status: 'FAILED', _count: { _all: 1 } },
    ]);
    const state = await refreshBulkJobCounters('j1');
    expect(state?.status).toBe('COMPLETED');
    const data = m.jobUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      total: 4, succeeded: 3, failed: 1, pending: 0, awaitingReview: 1, progress: 100, status: 'COMPLETED',
    });
    expect(data.completedAt).toBeInstanceOf(Date);
  });

  it('returns null for an unknown job', async () => {
    m.jobFindUnique.mockResolvedValue(null);
    expect(await refreshBulkJobCounters('nope')).toBeNull();
    expect(m.jobUpdate).not.toHaveBeenCalled();
  });
});

describe('startBulkAssessmentRun', () => {
  it('persists a BulkAssessmentJob with one item per unique submission and enqueues the coordinator', async () => {
    m.jobCreate.mockResolvedValue({ id: 'job-1' });
    const res = await startBulkAssessmentRun({
      assignmentId: 'a1', organizationId: 'o1', createdById: 'u1', submissionIds: ['s1', 's2', 's1'], force: true,
    });
    expect(res).toEqual({ jobId: 'job-1', submissionCount: 2 });
    const data = m.jobCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({ total: 2, pending: 2, status: 'QUEUED', force: true });
    expect(data.items.create).toEqual([{ submissionId: 's1' }, { submissionId: 's2' }]);
    const [name, payload, opts] = m.queueAdd.mock.calls[0];
    expect(name).toBe('bulk-assessment-coordinator');
    expect(payload).toMatchObject({ kind: 'coordinator', jobRecordId: 'job-1' });
    expect(payload.submissionIds).toBeUndefined();
    expect(opts.jobId).toBe('bulk-assessment-job-1');
  });

  it('marks the run failed with the reason when enqueue throws', async () => {
    m.jobCreate.mockResolvedValue({ id: 'job-2' });
    m.queueAdd.mockRejectedValue(new Error('redis down'));
    m.jobFindUnique.mockResolvedValue({ id: 'job-2', cancelRequested: false, status: 'QUEUED' });
    m.itemGroupBy.mockResolvedValue([{ status: 'FAILED', _count: { _all: 1 } }]);
    await expect(
      startBulkAssessmentRun({ assignmentId: 'a', organizationId: 'o', createdById: 'u', submissionIds: ['s1'] }),
    ).rejects.toThrow('redis down');
    expect(m.itemUpdateMany.mock.calls[0][0].data.status).toBe('FAILED');
    expect(m.jobUpdate.mock.calls.some((c) => String(c[0].data.error ?? '').includes('redis down'))).toBe(true);
  });

  it('rejects an empty run', async () => {
    await expect(
      startBulkAssessmentRun({ assignmentId: 'a', organizationId: 'o', createdById: 'u', submissionIds: [] }),
    ).rejects.toThrow('No submissions');
  });
});

describe('requestCancelBulkJob', () => {
  it('sets cancelRequested, cancels queued items and refreshes counters', async () => {
    m.jobFindFirst.mockResolvedValue({ id: 'j1', status: 'PROCESSING' });
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: true, status: 'PROCESSING' });
    m.itemGroupBy.mockResolvedValue([{ status: 'RUNNING', _count: { _all: 1 } }, { status: 'CANCELLED', _count: { _all: 2 } }]);
    await requestCancelBulkJob('j1', 'o1');
    expect(m.jobUpdateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'j1', organizationId: 'o1' }, data: { cancelRequested: true } });
    expect(m.itemUpdateMany.mock.calls[0][0]).toMatchObject({ where: { jobId: 'j1', status: 'QUEUED' }, data: { status: 'CANCELLED' } });
    expect(m.jobUpdate.mock.calls[0][0].data.status).toBe('CANCELLING');
  });

  it('404s for another organization and 409s for a finished job', async () => {
    m.jobFindFirst.mockResolvedValueOnce(null);
    await expect(requestCancelBulkJob('j1', 'other-org')).rejects.toMatchObject({ status: 404 });
    m.jobFindFirst.mockResolvedValueOnce({ id: 'j1', status: 'COMPLETED' });
    await expect(requestCancelBulkJob('j1', 'o1')).rejects.toBeInstanceOf(BulkJobError);
  });

  it('409s when the job finished between read and flag (race)', async () => {
    m.jobFindFirst.mockResolvedValue({ id: 'j1', status: 'PROCESSING' });
    m.jobUpdateMany.mockResolvedValue({ count: 0 });
    await expect(requestCancelBulkJob('j1', 'o1')).rejects.toMatchObject({ status: 409 });
  });
});

describe('retryBulkSubmission', () => {
  const job = { id: 'j1', assignmentId: 'a1', organizationId: 'o1', force: false, status: 'COMPLETED' };

  it('requeues a failed item under a new runNo (new idempotent key) and enqueues exactly one BullMQ job', async () => {
    m.jobFindFirst.mockResolvedValue(job);
    m.itemFindUnique.mockResolvedValue({ jobId: 'j1', submissionId: 's1', runNo: 0, status: 'FAILED' });
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: false, status: 'COMPLETED' });
    m.itemGroupBy.mockResolvedValue([{ status: 'QUEUED', _count: { _all: 1 } }]);
    const res = await retryBulkSubmission('j1', 's1', 'o1');
    expect(res.runNo).toBe(1);
    expect(m.itemUpdateMany.mock.calls[0][0].where).toMatchObject({ runNo: 0, status: { in: ['FAILED', 'CANCELLED'] } });
    expect(m.queueAdd).toHaveBeenCalledTimes(1);
    expect(m.queueAdd.mock.calls[0][2].jobId).toBe('bulk-assessment-sub-j1-s1-1');
    expect(m.queueAdd.mock.calls[0][1]).toMatchObject({ kind: 'submission', runNo: 1 });
  });

  it('double-click: the loser of the conditional update gets 409 and enqueues nothing', async () => {
    m.jobFindFirst.mockResolvedValue(job);
    m.itemFindUnique.mockResolvedValue({ jobId: 'j1', submissionId: 's1', runNo: 0, status: 'FAILED' });
    m.itemUpdateMany.mockResolvedValue({ count: 0 });
    await expect(retryBulkSubmission('j1', 's1', 'o1')).rejects.toMatchObject({ status: 409 });
    expect(m.queueAdd).not.toHaveBeenCalled();
  });

  it('refuses while the job is CANCELLING and 404s for unknown items', async () => {
    m.jobFindFirst.mockResolvedValueOnce({ ...job, status: 'CANCELLING' });
    await expect(retryBulkSubmission('j1', 's1', 'o1')).rejects.toMatchObject({ status: 409 });
    m.jobFindFirst.mockResolvedValueOnce(job);
    m.itemFindUnique.mockResolvedValueOnce(null);
    await expect(retryBulkSubmission('j1', 'zzz', 'o1')).rejects.toMatchObject({ status: 404 });
  });

  it('reverts the item to FAILED with the reason when re-enqueue throws', async () => {
    m.jobFindFirst.mockResolvedValue(job);
    m.itemFindUnique.mockResolvedValue({ jobId: 'j1', submissionId: 's1', runNo: 2, status: 'FAILED' });
    m.queueAdd.mockRejectedValue(new Error('redis down'));
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: false, status: 'COMPLETED' });
    m.itemGroupBy.mockResolvedValue([{ status: 'FAILED', _count: { _all: 1 } }]);
    await expect(retryBulkSubmission('j1', 's1', 'o1')).rejects.toThrow('redis down');
    const revert = m.itemUpdateMany.mock.calls[1][0];
    expect(revert.data.status).toBe('FAILED');
    expect(revert.data.error).toContain('redis down');
  });
});

describe('deriveReviewReasons', () => {
  it('flags low OCR confidence', () => {
    expect(
      deriveReviewReasons({ extractedAnswers: [{ questionLabel: '1', ocrConfidence: 0.4 }], answerRegions: null }),
    ).toContain('LOW_OCR_CONFIDENCE');
    expect(
      deriveReviewReasons({ extractedAnswers: [{ questionLabel: '1', ocrConfidence: 0.9 }], answerRegions: null }),
    ).toEqual([]);
  });

  it('flags unmappable answers and failed mapping from the mapper payload', () => {
    expect(
      deriveReviewReasons({ extractedAnswers: [], answerRegions: { regions: [], unmappedQuestions: ['3'] } }),
    ).toContain('UNMAPPED_ANSWER');
    const failed = deriveReviewReasons({ extractedAnswers: [], answerRegions: { regions: [], mappingFailed: true } });
    expect(failed).toContain('MAPPING_FAILED');
  });

  it('flags low-confidence regions, ambiguous matches and evaluator routing; accepts legacy array payloads', () => {
    const reasons = deriveReviewReasons({
      extractedAnswers: [],
      answerRegions: {
        regions: [{ questionNumber: '1', confidence: 0.65 }],
        answerSegments: [{ label: '1', ambiguous: true }],
        reviewRouting: { status: 'NEEDS_REVIEW', reasons: ['x'] },
      },
    });
    expect(reasons).toEqual(
      expect.arrayContaining(['LOW_REGION_CONFIDENCE', 'AMBIGUOUS_ANSWER_MATCH', 'EVALUATOR_FLAGGED']),
    );
    expect(deriveReviewReasons({ extractedAnswers: [], answerRegions: [{ confidence: 0.5 }] })).toContain(
      'LOW_REGION_CONFIDENCE',
    );
  });
});

describe('reconcileStuckBulkJobs', () => {
  const stale = new Date(Date.now() - 60 * 60 * 1000);
  const baseJob = { id: 'j1', assignmentId: 'a1', organizationId: 'o1', force: false, cancelRequested: false };

  it('resets orphaned RUNNING items and re-enqueues them', async () => {
    m.jobFindMany.mockResolvedValue([{ ...baseJob, status: 'PROCESSING', updatedAt: new Date() }]);
    m.itemFindMany.mockResolvedValue([{ submissionId: 's1', runNo: 0 }]);
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: false, status: 'PROCESSING' });
    m.itemGroupBy.mockResolvedValue([{ status: 'QUEUED', _count: { _all: 1 } }]);
    const r = await reconcileStuckBulkJobs();
    expect(r.requeuedItems).toBe(1);
    expect(m.queueAdd.mock.calls[0][2].jobId).toBe('bulk-assessment-sub-j1-s1-0');
  });

  it('re-enqueues the coordinator for a long-QUEUED job whose BullMQ job is gone', async () => {
    m.jobFindMany.mockResolvedValue([{ ...baseJob, status: 'QUEUED', updatedAt: stale }]);
    m.itemFindMany.mockResolvedValue([]);
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: false, status: 'QUEUED' });
    m.itemGroupBy.mockResolvedValue([{ status: 'QUEUED', _count: { _all: 2 } }]);
    const r = await reconcileStuckBulkJobs();
    expect(r.requeuedCoordinators).toBe(1);
    expect(m.queueAdd.mock.calls[0][0]).toBe('bulk-assessment-coordinator');
  });

  it('does not re-enqueue when the coordinator still exists in Redis', async () => {
    m.jobFindMany.mockResolvedValue([{ ...baseJob, status: 'QUEUED', updatedAt: stale }]);
    m.itemFindMany.mockResolvedValue([]);
    m.queueGetJob.mockResolvedValue({ id: 'bulk-assessment-j1' });
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: false, status: 'QUEUED' });
    m.itemGroupBy.mockResolvedValue([{ status: 'QUEUED', _count: { _all: 2 } }]);
    const r = await reconcileStuckBulkJobs();
    expect(r.requeuedCoordinators).toBe(0);
    expect(m.queueAdd).not.toHaveBeenCalled();
  });

  it('never resurrects a cancel-requested job: cancels queued items instead', async () => {
    m.jobFindMany.mockResolvedValue([{ ...baseJob, status: 'CANCELLING', cancelRequested: true, updatedAt: stale }]);
    m.jobFindUnique.mockResolvedValue({ id: 'j1', cancelRequested: true, status: 'CANCELLING' });
    m.itemGroupBy.mockResolvedValue([{ status: 'CANCELLED', _count: { _all: 2 } }]);
    await reconcileStuckBulkJobs();
    expect(m.queueAdd).not.toHaveBeenCalled();
    expect(m.itemUpdateMany.mock.calls[0][0].data.status).toBe('CANCELLED');
  });

  it('keeps going and does not swallow silently when one job throws', async () => {
    m.jobFindMany.mockResolvedValue([
      { ...baseJob, id: 'bad', status: 'PROCESSING', updatedAt: new Date() },
      { ...baseJob, id: 'ok', status: 'PROCESSING', updatedAt: new Date() },
    ]);
    m.itemFindMany.mockRejectedValueOnce(new Error('db')).mockResolvedValue([]);
    m.jobFindUnique.mockResolvedValue({ id: 'ok', cancelRequested: false, status: 'PROCESSING' });
    m.itemGroupBy.mockResolvedValue([{ status: 'SUCCEEDED', _count: { _all: 1 } }]);
    const r = await reconcileStuckBulkJobs();
    expect(r.finalizedJobs).toBe(1);
  });
});
