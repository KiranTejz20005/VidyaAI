import type { Assignment, AttemptStatus, StudentSubmission } from '@prisma/client';
import prisma from '../config/prisma';
import { STUDENT_OPEN_STATUSES } from '../security/assignment-access';

/** An attempt can be changed by the student only while it is in one of these states. */
export const EDITABLE_ATTEMPT_STATUSES: AttemptStatus[] = ['AVAILABLE', 'STARTED', 'IN_PROGRESS'];
export const DRAFT_FILE_TYPE = 'DRAFT';

export type AttemptErrorCode = 'ASSESSMENT_CLOSED' | 'DEADLINE_PASSED' | 'ALREADY_SUBMITTED';

const MESSAGES: Record<AttemptErrorCode, string> = {
  ASSESSMENT_CLOSED: 'This assessment is not open for answers.',
  DEADLINE_PASSED: 'The due date for this assessment has passed.',
  ALREADY_SUBMITTED: 'You have already submitted this assessment.',
};

export class AttemptError extends Error {
  constructor(public readonly code: AttemptErrorCode) {
    super(MESSAGES[code]);
    this.name = 'AttemptError';
  }
}

/** Due dates are chosen as a day, so a midnight value means "by the end of that day". */
export function submissionDeadline(dueDate: Date | string): Date {
  const due = new Date(dueDate);
  const isDateOnly =
    due.getUTCHours() === 0 && due.getUTCMinutes() === 0 && due.getUTCSeconds() === 0 && due.getUTCMilliseconds() === 0;
  return isDateOnly ? new Date(due.getTime() + 24 * 60 * 60 * 1000 - 1) : due;
}

export function isPastDeadline(dueDate: Date | string, now = new Date()): boolean {
  return now.getTime() > submissionDeadline(dueDate).getTime();
}

type AttemptAssignment = Pick<Assignment, 'id' | 'status' | 'dueDate'>;

export function assertAcceptingAnswers(assignment: AttemptAssignment, now = new Date()): void {
  if (!STUDENT_OPEN_STATUSES.includes(assignment.status)) throw new AttemptError('ASSESSMENT_CLOSED');
  if (isPastDeadline(assignment.dueDate, now)) throw new AttemptError('DEADLINE_PASSED');
}

export interface AttemptOwner {
  assignment: AttemptAssignment;
  studentId: string;
  organizationId: string;
}

const attemptKey = (o: AttemptOwner) => ({
  assignmentId_studentId: { assignmentId: o.assignment.id, studentId: o.studentId },
});

const isUniqueViolation = (err: unknown) => (err as { code?: string } | null)?.code === 'P2002';

export function findAttempt(owner: AttemptOwner): Promise<StudentSubmission | null> {
  return prisma.studentSubmission.findUnique({ where: attemptKey(owner) });
}

/**
 * Writes to the attempt only if the student may still edit it. The status check is part of
 * the UPDATE itself, so a late autosave can never overwrite a submission that just landed.
 */
async function writeEditableAttempt(
  owner: AttemptOwner,
  data: { fileUrl: string; fileType: string; status: AttemptStatus; submittedAt?: Date },
): Promise<StudentSubmission> {
  const update = () =>
    prisma.studentSubmission.updateMany({
      where: {
        assignmentId: owner.assignment.id,
        studentId: owner.studentId,
        status: { in: EDITABLE_ATTEMPT_STATUSES },
      },
      data,
    });

  if ((await update()).count === 0) {
    try {
      return await prisma.studentSubmission.create({
        data: {
          assignmentId: owner.assignment.id,
          studentId: owner.studentId,
          organizationId: owner.organizationId,
          ...data,
        },
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // The row exists: either another request just created it (retry), or it is already submitted.
      if ((await update()).count === 0) throw new AttemptError('ALREADY_SUBMITTED');
    }
  }
  return prisma.studentSubmission.findUniqueOrThrow({ where: attemptKey(owner) });
}

/** Opens the attempt once. Never touches a row that already holds a draft or a submission. */
export async function startAttempt(owner: AttemptOwner): Promise<StudentSubmission> {
  const existing = await findAttempt(owner);
  if (existing && existing.status !== 'AVAILABLE') return existing;
  assertAcceptingAnswers(owner.assignment);

  if (existing) {
    await prisma.studentSubmission.updateMany({
      where: { id: existing.id, status: 'AVAILABLE' },
      data: { status: 'STARTED' },
    });
  } else {
    try {
      return await prisma.studentSubmission.create({
        data: {
          assignmentId: owner.assignment.id,
          studentId: owner.studentId,
          organizationId: owner.organizationId,
          fileUrl: '',
          fileType: 'NONE',
          status: 'STARTED',
        },
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  return prisma.studentSubmission.findUniqueOrThrow({ where: attemptKey(owner) });
}

export async function saveAttemptDraft(owner: AttemptOwner, serializedAnswers: string): Promise<StudentSubmission> {
  assertAcceptingAnswers(owner.assignment);
  return writeEditableAttempt(owner, {
    fileUrl: serializedAnswers,
    fileType: DRAFT_FILE_TYPE,
    status: 'IN_PROGRESS',
  });
}

/** Cheap check before a file is uploaded; `submitAttempt` repeats it atomically. */
export async function assertCanSubmit(owner: AttemptOwner): Promise<void> {
  assertAcceptingAnswers(owner.assignment);
  const existing = await findAttempt(owner);
  if (existing && !EDITABLE_ATTEMPT_STATUSES.includes(existing.status)) throw new AttemptError('ALREADY_SUBMITTED');
}

export async function submitAttempt(
  owner: AttemptOwner,
  file: { fileUrl: string; fileType: string },
): Promise<StudentSubmission> {
  assertAcceptingAnswers(owner.assignment);
  return writeEditableAttempt(owner, { ...file, status: 'SUBMITTED', submittedAt: new Date() });
}
