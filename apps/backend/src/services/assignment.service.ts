import type { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import type { CreateAssignmentInput } from '../validators/assignment.validator';
import type { FileRef } from '../types/assignment.types';
import { logger } from '../utils/logger';
import { getGenerationQueue } from '../queues/generation.queue';
import { claimGeneration, failGeneration } from './generation-lifecycle.service';
import { clearPaperCooldown } from './generation-cooldown';

const QUEUE_UNAVAILABLE_MESSAGE = 'The generation queue is unavailable. Please try again in a moment.';

export interface AssignmentListResult {
  assignments: unknown[];
  total: number;
  page: number;
  limit: number;
}

export async function createAssignment(
  input: CreateAssignmentInput,
  files: FileRef[],
  organizationId: string,
  createdById?: string,
  classId?: string | null,
) {
  const { typeBreakdown, ...rest } = input;
  const assignment = await prisma.assignment.create({
    data: {
      ...rest,
      ...(typeBreakdown ? { typeBreakdown } : {}),
      dueDate: new Date(input.dueDate),
      uploadedFiles: files as any,
      status: 'DRAFT',
      organizationId,
      createdById: createdById ?? null,
      classId: classId ?? null,
      questionConfig: rest.questionConfig as any,
    },
  });

  logger.info(`Assignment created: ${assignment.id} by ${createdById ?? 'unknown'}`);
  return assignment;
}

const QUEUE_ADD_TIMEOUT_MS = 10_000;

export async function enqueueGeneration(
  assignmentId: string,
  userId: string,
  organizationId: string,
  options: { force?: boolean } = {},
): Promise<{ jobId: string; position: number; jobRecordId: string; generationSeq: number }> {
  const { jobRecordId, generationSeq } = await claimGeneration(assignmentId, organizationId, options);

  const queue = getGenerationQueue();
  const bullmqJobId = `gen-${assignmentId}-${jobRecordId}`;
  await prisma.generationJob.update({ where: { id: jobRecordId }, data: { bullmqJobId } });

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      queue.add('generate-paper', { assignmentId, jobRecordId, userId, organizationId }, { jobId: bullmqJobId }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Queue did not respond in time')), QUEUE_ADD_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    logger.error({ err, assignmentId, jobRecordId }, '[enqueueGeneration] Could not add job to the queue');
    // The worker ignores a job whose record is FAILED, so a late add is harmless.
    await failGeneration({
      assignmentId,
      jobRecordId,
      error: err instanceof Error ? err.message : String(err),
      userMessage: QUEUE_UNAVAILABLE_MESSAGE,
    });
    await clearPaperCooldown(userId);
    throw new Error(QUEUE_UNAVAILABLE_MESSAGE);
  } finally {
    if (timer) clearTimeout(timer);
  }

  const position = await queue.getWaitingCount().catch(() => 1);
  logger.info(`Enqueued generation job ${bullmqJobId} for assignment ${assignmentId}`);
  return { jobId: bullmqJobId, position, jobRecordId, generationSeq };
}

export async function listAssignments(
  page = 1,
  limit = 10,
  status?: import('@prisma/client').WorkflowStatus,
  organizationId?: string,
  createdById?: string,
  visibleTo?: Prisma.AssignmentWhereInput,
): Promise<AssignmentListResult> {
  const filter: Prisma.AssignmentWhereInput = { ...visibleTo };
  if (status) filter.status = status;
  if (organizationId) filter.organizationId = organizationId;
  if (createdById) filter.createdById = createdById;
  
  const skip = (page - 1) * limit;

  const [assignments, total] = await Promise.all([
    prisma.assignment.findMany({
      where: filter,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.assignment.count({ where: filter }),
  ]);

  return { assignments, total, page, limit };
}

export async function getAssignment(id: string, organizationId?: string) {
  const filter: any = { id };
  if (organizationId) filter.organizationId = organizationId;
  return prisma.assignment.findFirst({ where: filter });
}

export async function deleteAssignment(id: string, organizationId?: string): Promise<void> {
  const filter: any = { id };
  if (organizationId) filter.organizationId = organizationId;
  await prisma.assignment.deleteMany({ where: filter });
}
