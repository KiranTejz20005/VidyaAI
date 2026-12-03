import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UnrecoverableError } from 'bullmq';

const m = vi.hoisted(() => ({
  jobFindFirst: vi.fn(),
  jobFindUnique: vi.fn(),
  jobUpdate: vi.fn(),
  jobUpdateMany: vi.fn(),
  itemFindMany: vi.fn(),
  itemUpdateMany: vi.fn(),
  subFindFirst: vi.fn(),
  subUpdate: vi.fn(),
  evaluate: vi.fn(),
  collect: vi.fn(),
  refresh: vi.fn(),
  cancelQueued: vi.fn(),
  enqueueSubmission: vi.fn(),
}));

vi.mock('bullmq', () => {
  class UnrecoverableError extends Error {}
  class Worker {
    on = vi.fn();
  }
  return { Worker, UnrecoverableError };
});
vi.mock('../config/redis', () => ({ getBullRedisClient: vi.fn(() => ({})) }));
vi.mock('../utils/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock('../config/prisma', () => ({
  default: {
    bulkAssessmentJob: {
      findFirst: (...a: unknown[]) => m.jobFindFirst(...a),
      findUnique: (...a: unknown[]) => m.jobFindUnique(...a),
      update: (...a: unknown[]) => m.jobUpdate(...a),
      updateMany: (...a: unknown[]) => m.jobUpdateMany(...a),
    },
    bulkAssessmentItem: {
      findMany: (...a: unknown[]) => m.itemFindMany(...a),
      updateMany: (...a: unknown[]) => m.itemUpdateMany(...a),
    },
    studentSubmission: {
      findFirst: (...a: unknown[]) => m.subFindFirst(...a),
      update: (...a: unknown[]) => m.subUpdate(...a),
    },
  },
}));
vi.mock('../services/grader.service', () => ({ evaluateSubmission: (...a: unknown[]) => m.evaluate(...a) }));
vi.mock('../services/bulk-assessment.service', () => ({
  cancelQueuedItems: (...a: unknown[]) => m.cancelQueued(...a),
  collectReviewReasons: (...a: unknown[]) => m.collect(...a),
  enqueueSubmission: (...a: unknown[]) => m.enqueueSubmission(...a),
  refreshBulkJobCounters: (...a: unknown[]) => m.refresh(...a),
  reconcileStuckBulkJobs: vi.fn(),
}));

import { processCoordinator, processSubmission } from '../workers/assessment.worker';

const sub = (over: Record<string, unknown> = {}) => ({
  kind: 'submission' as const,
  jobRecordId: 'j1',
  assignmentId: 'a1',
  organizationId: 'o1',
  submissionId: 's1',
  runNo: 0,
  force: false,
  ...over,
});
const attempt = { made: 0, max: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  m.itemUpdateMany.mockResolvedValue({ count: 1 });
  m.jobFindUnique.mockResolvedValue({ cancelRequested: false });
  m.jobUpdateMany.mockResolvedValue({ count: 1 });
  m.cancelQueued.mockResolvedValue(0);
  m.refresh.mockResolvedValue({});
  m.subUpdate.mockResolvedValue({});
  m.collect.mockResolvedValue([]);
  m.evaluate.mockResolvedValue({});
  m.subFindFirst.mockResolvedValue({ id: 's1', status: 'SUBMITTED', evaluations: [] });
});

const lastItemWrite = () => m.itemUpdateMany.mock.calls.at(-1)![0];

describe('processCoordinator', () => {
  const data = { kind: 'coordinator' as const, jobRecordId: 'j1', assignmentId: 'a1', organizationId: 'o1' };
  const job = { id: 'j1', assignmentId: 'a1', organizationId: 'o1', force: false, cancelRequested: false };

  it('fails unrecoverably when the BulkAssessmentJob row is missing', async () => {
    m.jobFindFirst.mockResolvedValue(null);
    await expect(processCoordinator(data)).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('fans out QUEUED items from the DB with their runNo', async () => {
    m.jobFindFirst.mockResolvedValue(job);
    m.itemFindMany.mockResolvedValue([{ submissionId: 's1', runNo: 0 }, { submissionId: 's2', runNo: 1 }]);
    await processCoordinator(data);
    expect(m.enqueueSubmission.mock.calls.map((c) => [c[1], c[2]])).toEqual([['s1', 0], ['s2', 1]]);
    expect(m.jobUpdateMany.mock.calls[0][0].data.status).toBe('PROCESSING');
  });

  it('checks cancelRequested between submissions and stops fan-out', async () => {
    m.jobFindFirst.mockResolvedValue(job);
    m.itemFindMany.mockResolvedValue([
      { submissionId: 's1', runNo: 0 },
      { submissionId: 's2', runNo: 0 },
      { submissionId: 's3', runNo: 0 },
    ]);
    m.jobFindUnique
      .mockResolvedValueOnce({ cancelRequested: false })
      .mockResolvedValue({ cancelRequested: true });
    await processCoordinator(data);
    expect(m.enqueueSubmission).toHaveBeenCalledTimes(1);
    expect(m.cancelQueued).toHaveBeenCalledWith('j1');
    expect(m.refresh).toHaveBeenCalledWith('j1');
  });

  it('does not start a job that was cancelled before the coordinator ran', async () => {
    m.jobFindFirst.mockResolvedValue({ ...job, cancelRequested: true });
    await processCoordinator(data);
    expect(m.enqueueSubmission).not.toHaveBeenCalled();
    expect(m.cancelQueued).toHaveBeenCalled();
  });
});

describe('processSubmission', () => {
  it('skips a duplicate delivery: the claim is conditional on QUEUED + runNo', async () => {
    m.itemUpdateMany.mockResolvedValue({ count: 0 });
    await processSubmission(sub(), attempt);
    expect(m.evaluate).not.toHaveBeenCalled();
    const claim = m.itemUpdateMany.mock.calls[0][0];
    expect(claim.where).toMatchObject({ jobId: 'j1', submissionId: 's1', runNo: 0, status: 'QUEUED' });
    expect(claim.data.evaluationKey).toBe('j1:s1:0');
  });

  it('evaluates exactly once and records SUCCEEDED with no flags', async () => {
    await processSubmission(sub(), attempt);
    expect(m.evaluate).toHaveBeenCalledTimes(1);
    expect(m.evaluate).toHaveBeenCalledWith('s1');
    expect(lastItemWrite().data).toMatchObject({ status: 'SUCCEEDED', reasonCodes: [] });
    expect(m.subUpdate.mock.calls[0][0].data).toMatchObject({ reviewReasons: [], reviewFlaggedAt: null });
    expect(m.refresh).toHaveBeenCalledWith('j1');
  });

  it('flags low-OCR / unmappable answers on the submission and item (NEEDS_REVIEW)', async () => {
    m.collect.mockResolvedValue(['LOW_OCR_CONFIDENCE', 'UNMAPPED_ANSWER']);
    await processSubmission(sub(), attempt);
    expect(lastItemWrite().data).toMatchObject({
      status: 'NEEDS_REVIEW',
      reasonCodes: ['LOW_OCR_CONFIDENCE', 'UNMAPPED_ANSWER'],
    });
    const subWrite = m.subUpdate.mock.calls[0][0];
    expect(subWrite.data.reviewReasons).toEqual(['LOW_OCR_CONFIDENCE', 'UNMAPPED_ANSWER']);
    expect(subWrite.data.reviewFlaggedAt).toBeInstanceOf(Date);
  });

  it('honors cancelRequested before evaluating', async () => {
    m.jobFindUnique.mockResolvedValue({ cancelRequested: true });
    await processSubmission(sub(), attempt);
    expect(m.evaluate).not.toHaveBeenCalled();
    expect(lastItemWrite().data.status).toBe('CANCELLED');
  });

  it('does not re-grade graded or teacher-overridden submissions unless forced', async () => {
    m.subFindFirst.mockResolvedValue({ id: 's1', status: 'GRADED', evaluations: [{ isOverridden: true }] });
    await processSubmission(sub(), attempt);
    expect(m.evaluate).not.toHaveBeenCalled();
    expect(lastItemWrite().data.status).toBe('SUCCEEDED');

    await processSubmission(sub({ force: true }), attempt);
    expect(m.evaluate).toHaveBeenCalledTimes(1);
  });

  it('fails unrecoverably (no retry) for a submission outside the org scope, recording the reason', async () => {
    m.subFindFirst.mockResolvedValue(null);
    await expect(processSubmission(sub(), attempt)).rejects.toBeInstanceOf(UnrecoverableError);
    expect(lastItemWrite().data.status).toBe('FAILED');
    expect(lastItemWrite().data.error).toContain('not found');
  });

  it('releases the claim for BullMQ retry while attempts remain', async () => {
    m.evaluate.mockRejectedValue(new Error('ocr timeout'));
    await expect(processSubmission(sub(), { made: 0, max: 3 })).rejects.toThrow('ocr timeout');
    expect(lastItemWrite().data).toMatchObject({ status: 'QUEUED', error: 'ocr timeout' });
    expect(lastItemWrite().where.status).toBe('RUNNING');
  });

  it('records FAILED with the reason once attempts are exhausted and refreshes counters', async () => {
    m.evaluate.mockRejectedValue(new Error('ocr timeout'));
    await expect(processSubmission(sub(), { made: 2, max: 3 })).rejects.toThrow('ocr timeout');
    expect(lastItemWrite().data).toMatchObject({ status: 'FAILED', error: 'ocr timeout' });
    expect(m.refresh).toHaveBeenCalledWith('j1');
  });
});
