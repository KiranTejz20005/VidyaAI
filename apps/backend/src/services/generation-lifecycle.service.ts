import type { Prisma, WorkflowStatus } from '@prisma/client';
import { ConflictError } from '../api/common/errors';
import prisma from '../config/prisma';
import { getGenerationQueue } from '../queues/generation.queue';
import { logger } from '../utils/logger';

/**
 * Single owner of the Assignment <-> GenerationJob state machine.
 *
 * Every write is conditional on `Assignment.activeGenerationJobId`, so a job
 * that has been superseded (double click, forced regeneration, late retry) can
 * never change the assignment another job now owns.
 */

/** GenerationJob.status values that mean "work is still outstanding". */
export const IN_PROGRESS_JOB_STATUSES = [
  'queued',
  'extracting_content',
  'topic_preprocessing',
  'generation_planning',
  'batch_generating',
  'provider_retry',
  'validation_retry',
  'recovering_batches',
  'validating',
  'answer_key_generating',
  'pdf_composing',
  'persisting',
  'pdf-generating',
];

const RUNNING_JOB_STATUSES = IN_PROGRESS_JOB_STATUSES.filter((status) => status !== 'queued');

export const SUPERSEDED_JOB_STATUS = 'SUPERSEDED';

/** A queued row this old is checked against BullMQ before anything is failed. */
const QUEUED_CHECK_AFTER_MS = 2 * 60 * 1000;
/** Generation is capped at 2 minutes; 10 minutes without a progress write means the worker died. */
const STUCK_AFTER_MS = 10 * 60 * 1000;
const SWEEP_BATCH_SIZE = 25;

/** BullMQ states in which the job will still be picked up. */
const LIVE_QUEUE_STATES = new Set(['waiting', 'active', 'delayed', 'prioritized', 'waiting-children', 'paused']);

/** Assessment states in which a paper is under review, live, or has been answered: it must not change any more. */
export const LOCKED_ASSIGNMENT_STATUSES: WorkflowStatus[] = ['PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'ACTIVE', 'ARCHIVED'];

export class GenerationInProgressError extends ConflictError {
  constructor() {
    super('Generation is already in progress for this assignment.');
    this.name = 'GenerationInProgressError';
  }
}

export interface GenerationClaim {
  jobRecordId: string;
  generationSeq: number;
}

/**
 * Atomically makes a new job the owner of the assignment. The row lock
 * serialises concurrent requests, so exactly one of two double clicks wins.
 */
export async function claimGeneration(
  assignmentId: string,
  organizationId: string,
  options: { force?: boolean } = {},
): Promise<GenerationClaim> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Assignment" WHERE "id" = ${assignmentId} FOR UPDATE`;
    const assignment = await tx.assignment.findFirst({
      where: { id: assignmentId, organizationId },
      select: { status: true, generationSeq: true, activeGenerationJobId: true },
    });
    if (!assignment) throw new Error(`Assignment ${assignmentId} not found`);
    if (LOCKED_ASSIGNMENT_STATUSES.includes(assignment.status)) {
      throw new ConflictError('This paper has been submitted for approval or published and can no longer be regenerated');
    }

    if (!options.force && assignment.activeGenerationJobId) {
      const active = await tx.generationJob.findUnique({
        where: { id: assignment.activeGenerationJobId },
        select: { status: true, updatedAt: true },
      });
      const isLive =
        !!active &&
        IN_PROGRESS_JOB_STATUSES.includes(active.status) &&
        active.updatedAt.getTime() > Date.now() - STUCK_AFTER_MS;
      if (isLive) throw new GenerationInProgressError();
    }

    await tx.generationJob.updateMany({
      where: { assignmentId, status: { in: IN_PROGRESS_JOB_STATUSES } },
      data: { status: SUPERSEDED_JOB_STATUS, completedAt: new Date(), error: 'Replaced by a newer generation request' },
    });

    const generationSeq = (assignment.generationSeq ?? 0) + 1;
    const job = await tx.generationJob.create({
      data: { assignmentId, organizationId, generationSeq, status: 'queued', startedAt: new Date() },
    });
    await tx.assignment.update({
      where: { id: assignmentId },
      data: { generationSeq, status: 'GENERATING', finalizedAt: null, activeGenerationJobId: job.id },
    });
    return { jobRecordId: job.id, generationSeq };
  });
}

export interface FinalizeInput {
  assignmentId: string;
  jobRecordId: string;
  status: 'COMPLETED' | 'PARTIALLY_GENERATED';
  /** Merged into the metadata savePaper already stored. */
  meta?: Record<string, unknown>;
}

/** Marks a generation as finished. Returns false when the job no longer owns the assignment. */
export async function finalizeGeneration({ assignmentId, jobRecordId, status, meta }: FinalizeInput): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.assignment.findUnique({ where: { id: assignmentId }, select: { generationMeta: true } });
    const existingMeta =
      current?.generationMeta && typeof current.generationMeta === 'object' && !Array.isArray(current.generationMeta)
        ? (current.generationMeta as Record<string, unknown>)
        : {};
    const { count } = await tx.assignment.updateMany({
      where: { id: assignmentId, activeGenerationJobId: jobRecordId, status: 'GENERATING' },
      data: {
        status,
        finalizedAt: new Date(),
        generationMeta: { ...existingMeta, ...(meta ?? {}), status } as Prisma.InputJsonValue,
      },
    });
    if (count === 0) return false;
    await tx.generationJob.updateMany({
      where: { id: jobRecordId },
      data: { status: 'completed', progress: 100, stageIndex: 100, completedAt: new Date(), progressVersion: { increment: 1 } },
    });
    return true;
  });
}

export interface FailInput {
  assignmentId: string;
  jobRecordId: string;
  /** Technical reason, kept on the job row. */
  error: string;
  /** Message a teacher can act on. */
  userMessage: string;
  meta?: Record<string, unknown>;
  /** Only fail the job if it is still in one of these states. */
  fromStatuses?: string[];
}

export interface FailResult {
  /** False when the job had already moved on or lost ownership; nothing was announced. */
  applied: boolean;
  /** True when an earlier paper survives, so the assignment is still usable. */
  keptPreviousPaper: boolean;
}

/**
 * Fails a generation without ever deleting the teacher's assignment. If an
 * earlier version of the paper exists the assignment goes back to being usable.
 */
export async function failGeneration(input: FailInput): Promise<FailResult> {
  const { assignmentId, jobRecordId, error, userMessage, meta, fromStatuses = IN_PROGRESS_JOB_STATUSES } = input;
  return prisma.$transaction(async (tx) => {
    const failed = await tx.generationJob.updateMany({
      where: { id: jobRecordId, status: { in: fromStatuses } },
      data: { status: 'FAILED', error, completedAt: new Date(), progressVersion: { increment: 1 } },
    });
    if (failed.count === 0) return { applied: false, keptPreviousPaper: false };

    const previousPaper = await tx.generatedPaper.findFirst({ where: { assignmentId }, select: { id: true } });
    const keptPreviousPaper = Boolean(previousPaper);
    const { count } = await tx.assignment.updateMany({
      where: { id: assignmentId, activeGenerationJobId: jobRecordId, status: 'GENERATING' },
      data: keptPreviousPaper
        ? { status: 'COMPLETED', finalizedAt: new Date() }
        : {
            status: 'FAILED',
            generationMeta: { ...(meta ?? {}), status: 'failed', failureReason: userMessage } as Prisma.InputJsonValue,
          },
    });
    return { applied: count > 0, keptPreviousPaper };
  });
}

export interface StaleJobFailure {
  assignmentId: string;
  jobRecordId: string;
  generationSeq: number;
  progressVersion: number;
  message: string;
}

async function isStillQueued(bullmqJobId: string): Promise<boolean> {
  if (!bullmqJobId) return false;
  const job = await getGenerationQueue().getJob(bullmqJobId);
  return job ? LIVE_QUEUE_STATES.has(await job.getState()) : false;
}

/**
 * Finds jobs nothing is going to finish and fails them. A job that is merely
 * waiting its turn behind a busy worker is left alone.
 */
export async function failStaleGenerationJobs(now = Date.now()): Promise<StaleJobFailure[]> {
  const select = { id: true, assignmentId: true, bullmqJobId: true, generationSeq: true, progressVersion: true } as const;
  const [queued, running] = await Promise.all([
    prisma.generationJob.findMany({
      where: { status: 'queued', createdAt: { lte: new Date(now - QUEUED_CHECK_AFTER_MS) } },
      orderBy: { createdAt: 'asc' },
      take: SWEEP_BATCH_SIZE,
      select,
    }),
    prisma.generationJob.findMany({
      where: { status: { in: RUNNING_JOB_STATUSES }, updatedAt: { lte: new Date(now - STUCK_AFTER_MS) } },
      orderBy: { updatedAt: 'asc' },
      take: SWEEP_BATCH_SIZE,
      select,
    }),
  ]);

  const candidates = [
    ...queued.map((job) => ({ job, from: ['queued'], message: 'Generation was lost from the queue. Please try again.' })),
    ...running.map((job) => ({ job, from: RUNNING_JOB_STATUSES, message: 'Generation stopped responding. Please try again.' })),
  ];

  const failures: StaleJobFailure[] = [];
  for (const { job, from, message } of candidates) {
    try {
      if (from[0] === 'queued' && (await isStillQueued(job.bullmqJobId))) continue;
      const { applied } = await failGeneration({
        assignmentId: job.assignmentId,
        jobRecordId: job.id,
        error: message,
        userMessage: message,
        fromStatuses: from,
      });
      if (!applied) continue;
      logger.warn(`[WATCHDOG] Generation job ${job.id} failed: ${message}`);
      failures.push({
        assignmentId: job.assignmentId,
        jobRecordId: job.id,
        generationSeq: job.generationSeq,
        progressVersion: job.progressVersion + 1,
        message,
      });
    } catch (err) {
      // If Redis cannot answer, the job may well be alive: leave it for the next sweep.
      logger.warn({ err, jobRecordId: job.id }, '[WATCHDOG] Could not evaluate job; skipping');
    }
  }
  return failures;
}
