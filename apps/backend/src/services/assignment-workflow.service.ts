import type { Assignment, Prisma, WorkflowStatus } from '@prisma/client';
import prisma from '../config/prisma';
import { ApiError } from '../api/common/errors';
import { workflowEngine } from '../workflows/workflow-engine';

/**
 * The only way an assignment's review status changes. Checks the move is legal and applies it only
 * if nobody changed the status in the meantime, so two reviewers cannot both decide the same paper.
 */
export async function transitionAssignment(
  assignment: Pick<Assignment, 'id' | 'status'>,
  to: WorkflowStatus,
  data: Omit<Prisma.AssignmentUncheckedUpdateManyInput, 'status'> = {},
): Promise<Assignment> {
  const illegal = () => ApiError.conflict(`This paper is ${label(assignment.status)} and cannot be ${ACTION[to] ?? `moved to ${label(to)}`}.`);
  if (assignment.status === to || !workflowEngine.canTransition(assignment.status, to)) throw illegal();
  if (to === 'PENDING_APPROVAL' || to === 'PUBLISHED') {
    const paper = await prisma.generatedPaper.findFirst({ where: { assignmentId: assignment.id }, select: { id: true } });
    if (!paper) throw ApiError.conflict('Generate the question paper first.');
  }
  const { count } = await prisma.assignment.updateMany({
    where: { id: assignment.id, status: assignment.status },
    data: { ...data, status: to },
  });
  if (count === 0) throw ApiError.conflict('Someone else just changed this paper. Reload the page and try again.');
  return prisma.assignment.findUniqueOrThrow({ where: { id: assignment.id } });
}

/** An administrator's approval both approves a paper and releases it to students. */
export async function approveAndPublish(
  assignment: Pick<Assignment, 'id' | 'status'>,
  reviewerId: string | undefined,
): Promise<Assignment> {
  const now = new Date();
  const approved =
    assignment.status === 'APPROVED'
      ? assignment
      : await transitionAssignment(assignment, 'APPROVED', { approvedBy: reviewerId, approvedAt: now, reviewComments: null });
  return transitionAssignment(approved, 'PUBLISHED', { publishedAt: now });
}

const label = (status: string) => status.toLowerCase().replace(/_/g, ' ');

const ACTION: Partial<Record<WorkflowStatus, string>> = {
  PENDING_APPROVAL: 'sent for approval',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  PUBLISHED: 'published',
  ARCHIVED: 'closed',
  DRAFT: 'sent back for changes',
};
