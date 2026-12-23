import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const model = () => ({
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  });
  const client: any = { assignment: model(), generationJob: model(), generatedPaper: model(), $queryRaw: vi.fn() };
  client.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(client));
  return client;
});
const queue = vi.hoisted(() => ({ getJob: vi.fn(), add: vi.fn(), getWaitingCount: vi.fn() }));

vi.mock('../config/prisma', () => ({ default: db }));
vi.mock('../queues/generation.queue', () => ({ getGenerationQueue: () => queue }));

import {
  claimGeneration,
  failGeneration,
  failStaleGenerationJobs,
  finalizeGeneration,
  GenerationInProgressError,
} from '../services/generation-lifecycle.service';
import { enqueueGeneration } from '../services/assignment.service';
import { difficultyInstructions, teacherInstructions } from '../services/ai.service';

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.generationJob.updateMany.mockResolvedValue({ count: 1 });
  db.assignment.updateMany.mockResolvedValue({ count: 1 });
  db.generationJob.findMany.mockResolvedValue([]);
  queue.getWaitingCount.mockResolvedValue(0);
});

describe('claimGeneration', () => {
  it('rejects a second request while a job is live', async () => {
    db.assignment.findFirst.mockResolvedValue({ generationSeq: 1, activeGenerationJobId: 'j1' });
    db.generationJob.findUnique.mockResolvedValue({ status: 'batch_generating', updatedAt: new Date() });
    await expect(claimGeneration('a1', 'org1')).rejects.toBeInstanceOf(GenerationInProgressError);
    expect(db.generationJob.create).not.toHaveBeenCalled();
  });

  it('locks the row, supersedes older jobs and takes ownership', async () => {
    db.assignment.findFirst.mockResolvedValue({ generationSeq: 1, activeGenerationJobId: 'j1' });
    db.generationJob.findUnique.mockResolvedValue({ status: 'completed', updatedAt: new Date() });
    db.generationJob.create.mockResolvedValue({ id: 'j2' });

    await expect(claimGeneration('a1', 'org1')).resolves.toEqual({ jobRecordId: 'j2', generationSeq: 2 });

    expect(db.$queryRaw).toHaveBeenCalledOnce();
    expect(db.generationJob.updateMany.mock.calls[0][0].data.status).toBe('SUPERSEDED');
    expect(db.assignment.update.mock.calls[0][0].data).toMatchObject({ activeGenerationJobId: 'j2', status: 'GENERATING' });
  });

  it('allows a new job when the previous one died without finishing', async () => {
    db.assignment.findFirst.mockResolvedValue({ generationSeq: 1, activeGenerationJobId: 'j1' });
    db.generationJob.findUnique.mockResolvedValue({ status: 'validating', updatedAt: new Date(Date.now() - 11 * 60_000) });
    db.generationJob.create.mockResolvedValue({ id: 'j2' });
    await expect(claimGeneration('a1', 'org1')).resolves.toMatchObject({ jobRecordId: 'j2' });
  });

  it('never claims an assignment from another organization', async () => {
    db.assignment.findFirst.mockResolvedValue(null);
    await expect(claimGeneration('a1', 'other-org')).rejects.toThrow(/not found/);
  });
});

describe('failGeneration', () => {
  it('marks a first failure FAILED and never deletes the assignment', async () => {
    db.generatedPaper.findFirst.mockResolvedValue(null);
    const result = await failGeneration({ assignmentId: 'a1', jobRecordId: 'j1', error: 'boom', userMessage: 'Try again' });
    expect(result).toEqual({ applied: true, keptPreviousPaper: false });
    expect(db.assignment.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'a1', activeGenerationJobId: 'j1', status: 'GENERATING' },
      data: { status: 'FAILED', generationMeta: { failureReason: 'Try again' } },
    });
    expect(db.assignment.delete).not.toHaveBeenCalled();
  });

  it('keeps the assignment usable when an earlier paper exists', async () => {
    db.generatedPaper.findFirst.mockResolvedValue({ id: 'p0' });
    const result = await failGeneration({ assignmentId: 'a1', jobRecordId: 'j2', error: 'boom', userMessage: 'x' });
    expect(result.keptPreviousPaper).toBe(true);
    expect(db.assignment.updateMany.mock.calls[0][0].data.status).toBe('COMPLETED');
  });

  it('does not touch the assignment when the job already moved on', async () => {
    db.generationJob.updateMany.mockResolvedValue({ count: 0 });
    const result = await failGeneration({ assignmentId: 'a1', jobRecordId: 'j1', error: 'x', userMessage: 'x' });
    expect(result.applied).toBe(false);
    expect(db.assignment.updateMany).not.toHaveBeenCalled();
  });
});

describe('finalizeGeneration', () => {
  it('stores a partial result as partial and keeps existing metadata', async () => {
    db.assignment.findUnique.mockResolvedValue({ generationMeta: { storageKey: 'k' } });
    await expect(
      finalizeGeneration({ assignmentId: 'a1', jobRecordId: 'j1', status: 'PARTIALLY_GENERATED', meta: { generatedQuestionCount: 3 } }),
    ).resolves.toBe(true);
    expect(db.assignment.updateMany.mock.calls[0][0].data).toMatchObject({
      status: 'PARTIALLY_GENERATED',
      generationMeta: { storageKey: 'k', generatedQuestionCount: 3 },
    });
  });

  it('refuses a superseded job', async () => {
    db.assignment.findUnique.mockResolvedValue({ generationMeta: null });
    db.assignment.updateMany.mockResolvedValue({ count: 0 });
    await expect(finalizeGeneration({ assignmentId: 'a1', jobRecordId: 'old', status: 'COMPLETED' })).resolves.toBe(false);
    expect(db.generationJob.updateMany).not.toHaveBeenCalled();
  });
});

describe('failStaleGenerationJobs', () => {
  const row = { id: 'j1', assignmentId: 'a1', bullmqJobId: 'b1', generationSeq: 1, progressVersion: 4 };

  it('leaves a job alone while it is still waiting behind a busy worker', async () => {
    db.generationJob.findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
    queue.getJob.mockResolvedValue({ getState: async () => 'waiting' });
    await expect(failStaleGenerationJobs()).resolves.toEqual([]);
    expect(db.generationJob.updateMany).not.toHaveBeenCalled();
  });

  it('fails a queued row BullMQ no longer knows about', async () => {
    db.generationJob.findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
    queue.getJob.mockResolvedValue(undefined);
    const failures = await failStaleGenerationJobs();
    expect(failures).toHaveLength(1);
    expect(db.generationJob.updateMany.mock.calls[0][0].where.status).toEqual({ in: ['queued'] });
  });

  it('does not fail anything when Redis cannot answer', async () => {
    db.generationJob.findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
    queue.getJob.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(failStaleGenerationJobs()).resolves.toEqual([]);
  });
});

describe('a paper that is in review or released', () => {
  it.each(['PENDING_APPROVAL', 'PUBLISHED', 'ARCHIVED'])('is never regenerated (%s), even with force', async (status) => {
    db.assignment.findFirst.mockResolvedValue({ status, generationSeq: 1, activeGenerationJobId: null });
    await expect(claimGeneration('a1', 'org1', { force: true })).rejects.toMatchObject({ statusCode: 409 });
    expect(db.generationJob.create).not.toHaveBeenCalled();
  });
});

describe('enqueueGeneration', () => {
  it('fails the claimed job when the queue rejects it, so the assignment is not stuck', async () => {
    db.assignment.findFirst.mockResolvedValue({ generationSeq: 0, activeGenerationJobId: null });
    db.generationJob.create.mockResolvedValue({ id: 'j1' });
    queue.add.mockRejectedValue(new Error('redis down'));
    await expect(enqueueGeneration('a1', 'u1', 'org1')).rejects.toThrow(/queue is unavailable/);
    expect(db.assignment.updateMany.mock.calls.at(-1)?.[0].data.status).toBe('FAILED');
  });
});

describe('generation prompt inputs', () => {
  it('includes the difficulty mix and the teacher instructions', () => {
    const questionConfig = { types: [], count: 5, difficulty: { easy: 20, medium: 50, hard: 30 } };
    expect(difficultyInstructions({ questionConfig })).toContain('20% easy, 50% medium and 30% hard');
    expect(teacherInstructions({ additionalInstructions: ' Focus on unit 3 ' })).toContain('Focus on unit 3');
    expect(teacherInstructions({ additionalInstructions: '  ' })).toBe('');
  });
});
