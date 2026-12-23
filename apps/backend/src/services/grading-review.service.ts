import type { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import { logger } from '../utils/logger';
import { ApiError } from '../api/common/errors';
import { sendNotification } from './notification.service';
import { AnalyticsService } from './analytics.service';
import { withCriterionIds } from './grading-criteria';

export type ReviewStatus = 'PENDING_REVIEW' | 'APPROVED' | 'PUBLISHED';
export type OrgFilter = { organizationId?: string };

interface NormalizedCriterion {
  criterionId: string;
  criterionName: string;
  score: number;
  maxScore: number;
  explanation: string;
  teacherComment?: string;
  [key: string]: unknown;
}

export function normalizeCriteria(raw: unknown): NormalizedCriterion[] {
  return withCriterionIds(raw).map((g) => {
    const max = Number(g.maxScore ?? g.maxMarks);
    return {
      ...g,
      criterionId: String(g.criterionId),
      criterionName: String(g.criterionName),
      score: Number(g.score) || 0,
      maxScore: Number.isFinite(max) ? max : NaN,
      explanation: String(g.explanation ?? ''),
    };
  });
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function snapshot(ev: {
  score: number;
  totalMarks: number;
  criteriaGrades: unknown;
  reviewStatus: string;
  isOverridden: boolean;
  version: number;
}) {
  return {
    score: ev.score,
    totalMarks: ev.totalMarks,
    criteriaGrades: ev.criteriaGrades,
    reviewStatus: ev.reviewStatus,
    isOverridden: ev.isOverridden,
    version: ev.version,
  };
}

// ───────────────────────────── review queue ─────────────────────────────

export interface QueueOptions {
  status: ReviewStatus | 'ALL';
  flaggedOnly?: boolean;
  page: number;
  pageSize: number;
}

export async function getReviewQueue(assignmentId: string, org: OrgFilter, opts: QueueOptions) {
  const where: Prisma.SubmissionEvaluationWhereInput = {
    submission: { assignmentId, ...org },
    ...(opts.status !== 'ALL' ? { reviewStatus: opts.status } : {}),
    ...(opts.flaggedOnly ? { NOT: { flaggedReasons: { equals: [] as unknown as Prisma.InputJsonValue } } } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.submissionEvaluation.count({ where }),
    prisma.submissionEvaluation.findMany({
      where,
      orderBy: [{ aiConfidence: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: { submission: { select: { id: true, studentId: true, status: true } } },
    }),
  ]);

  const studentIds = Array.from(new Set(rows.map((r) => r.submission.studentId)));
  const users = studentIds.length
    ? await prisma.user.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const names = new Map(users.map((u) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim()]));

  const data = rows.map((r) => ({
    submissionId: r.submissionId,
    studentId: r.submission.studentId,
    studentName: names.get(r.submission.studentId) || r.submission.studentId,
    submissionStatus: r.submission.status,
    evaluationId: r.id,
    aiConfidence: r.aiConfidence ?? null,
    aiScore: r.aiScore ?? null,
    score: r.score,
    totalMarks: r.totalMarks,
    reviewStatus: r.reviewStatus,
    flaggedReasons: Array.isArray(r.flaggedReasons) ? (r.flaggedReasons as string[]) : [],
    isOverridden: r.isOverridden,
    version: r.version,
    evaluatedAt: r.aiEvaluatedAt,
  }));

  return {
    data,
    meta: {
      page: opts.page,
      pageSize: opts.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / opts.pageSize)),
    },
  };
}

// ───────────────────────────── teacher override ─────────────────────────────

export interface CriterionEdit {
  criterionId: string;
  score?: number;
  comment?: string;
}

export interface OverrideInput {
  submissionId: string;
  assignmentId: string;
  org: OrgFilter;
  actorId: string;
  expectedVersion: number;
  edits: CriterionEdit[];
  reason?: string;
}

/**
 * Applies per-criterion edits. The original AI output (aiScore / aiCriteriaGrades) is never touched; every
 * change appends an immutable EvaluationRevision. The write is guarded by `version` so a concurrent edit
 * loses with a 409 instead of silently clobbering the other teacher's marks.
 */
export async function applyCriterionOverride(input: OverrideInput) {
  const { submissionId, assignmentId, org, actorId, expectedVersion, edits, reason } = input;

  return prisma.$transaction(async (tx) => {
    const ev = await tx.submissionEvaluation.findFirst({
      where: { submissionId, submission: { assignmentId, ...org } },
    });
    if (!ev) throw ApiError.notFound('Evaluation not found for this submission');
    if (ev.reviewStatus === 'PUBLISHED') {
      throw new ApiError(409, 'ALREADY_PUBLISHED', 'Published results cannot be edited');
    }
    if (ev.version !== expectedVersion) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'This evaluation was changed by someone else', {
        currentVersion: ev.version,
      });
    }

    const criteria = normalizeCriteria(ev.criteriaGrades);
    const byId = new Map(criteria.map((c) => [c.criterionId, c]));
    const seen = new Set<string>();
    for (const edit of edits) {
      if (seen.has(edit.criterionId)) throw ApiError.badRequest(`Duplicate criterion ${edit.criterionId}`);
      seen.add(edit.criterionId);
      const target = byId.get(edit.criterionId);
      if (!target) throw ApiError.badRequest(`Unknown criterion ${edit.criterionId}`);
      if (edit.score !== undefined) {
        if (!Number.isFinite(target.maxScore)) {
          throw ApiError.badRequest(`Criterion ${edit.criterionId} has no maximum score`);
        }
        if (!Number.isFinite(edit.score) || edit.score < 0 || edit.score > target.maxScore) {
          throw ApiError.badRequest(
            `Score for criterion ${edit.criterionId} must be between 0 and ${target.maxScore}`,
          );
        }
        target.score = edit.score;
      }
      if (edit.comment !== undefined) target.teacherComment = edit.comment;
    }

    const total = round2(criteria.reduce((sum, c) => sum + c.score, 0));
    if (total > ev.totalMarks + 1e-9) {
      throw ApiError.badRequest(`Total ${total} would exceed the maximum of ${ev.totalMarks}`);
    }

    const now = new Date();
    const legacyAi = ev.aiScore == null && !ev.isOverridden;
    const res = await tx.submissionEvaluation.updateMany({
      where: { id: ev.id, version: ev.version, reviewStatus: { not: 'PUBLISHED' } },
      data: {
        score: total,
        criteriaGrades: criteria as unknown as Prisma.InputJsonValue,
        isOverridden: true,
        overriddenBy: actorId,
        overriddenAt: now,
        overrideReason: reason ?? 'Teacher criterion edit',
        reviewStatus: 'PENDING_REVIEW',
        reviewedBy: null,
        reviewedAt: null,
        version: { increment: 1 },
        // Legacy rows predate ai* columns: capture the pre-edit values once so the original is preserved.
        ...(legacyAi
          ? { aiScore: ev.score, aiCriteriaGrades: ev.criteriaGrades as Prisma.InputJsonValue }
          : {}),
      },
    });
    if (res.count !== 1) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'This evaluation was changed by someone else');
    }

    const updated = await tx.submissionEvaluation.findUniqueOrThrow({ where: { id: ev.id } });
    await tx.evaluationRevision.create({
      data: {
        evaluationId: ev.id,
        before: snapshot(ev) as unknown as Prisma.InputJsonValue,
        after: { ...snapshot(updated), aiScore: updated.aiScore, edits } as unknown as Prisma.InputJsonValue,
        actorId,
        reason: reason ?? 'Teacher criterion edit',
        kind: 'OVERRIDE',
        fromVersion: ev.version,
        toVersion: updated.version,
      },
    });
    return updated;
  });
}

// ───────────────────────────── approve ─────────────────────────────

export interface ApproveInput {
  assignmentId: string;
  org: OrgFilter;
  actorId: string;
  submissionIds: string[];
  skipFlagged?: boolean;
  expectedVersion?: number;
}

export interface ApproveResult {
  approved: string[];
  alreadyApproved: string[];
  skipped: { submissionId: string; reason: string }[];
}

export async function approveEvaluations(input: ApproveInput): Promise<ApproveResult> {
  const { assignmentId, org, actorId, submissionIds, skipFlagged, expectedVersion } = input;
  return prisma.$transaction(async (tx) => {
    const rows = await tx.submissionEvaluation.findMany({
      where: { submissionId: { in: submissionIds }, submission: { assignmentId, ...org } },
    });
    const bySub = new Map(rows.map((r) => [r.submissionId, r]));
    const result: ApproveResult = { approved: [], alreadyApproved: [], skipped: [] };

    for (const submissionId of submissionIds) {
      const ev = bySub.get(submissionId);
      if (!ev) {
        result.skipped.push({ submissionId, reason: 'NOT_FOUND' });
        continue;
      }
      if (ev.reviewStatus !== 'PENDING_REVIEW') {
        result.alreadyApproved.push(submissionId);
        continue;
      }
      if (expectedVersion !== undefined && ev.version !== expectedVersion) {
        throw new ApiError(409, 'VERSION_CONFLICT', 'This evaluation was changed by someone else', {
          currentVersion: ev.version,
        });
      }
      const flagged = Array.isArray(ev.flaggedReasons) && (ev.flaggedReasons as unknown[]).length > 0;
      if (skipFlagged && flagged && !ev.isOverridden) {
        result.skipped.push({ submissionId, reason: 'FLAGGED_NEEDS_REVIEW' });
        continue;
      }
      const res = await tx.submissionEvaluation.updateMany({
        where: { id: ev.id, version: ev.version, reviewStatus: 'PENDING_REVIEW' },
        data: {
          reviewStatus: 'APPROVED',
          reviewedBy: actorId,
          reviewedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        result.skipped.push({ submissionId, reason: 'CONCURRENT_CHANGE' });
        continue;
      }
      await tx.evaluationRevision.create({
        data: {
          evaluationId: ev.id,
          before: snapshot(ev) as unknown as Prisma.InputJsonValue,
          after: { ...snapshot(ev), reviewStatus: 'APPROVED', version: ev.version + 1 } as unknown as Prisma.InputJsonValue,
          actorId,
          reason: 'Approved',
          kind: 'APPROVE',
          fromVersion: ev.version,
          toVersion: ev.version + 1,
        },
      });
      result.approved.push(submissionId);
    }
    return result;
  });
}

// ───────────────────────────── publish ─────────────────────────────

export interface PublishInput {
  assignmentId: string;
  org: OrgFilter;
  actorId: string;
  submissionIds?: string[];
  force?: boolean;
}

export interface PublishResult {
  published: string[];
  alreadyPublished: string[];
  blocked: { submissionId: string; reason: string }[];
}

export async function publishEvaluations(input: PublishInput): Promise<PublishResult> {
  const { assignmentId, org, actorId, submissionIds, force } = input;

  const { result, notifyTargets } = await prisma.$transaction(async (tx) => {
    const rows = await tx.submissionEvaluation.findMany({
      where: {
        submission: { assignmentId, ...org },
        ...(submissionIds ? { submissionId: { in: submissionIds } } : {}),
      },
      include: {
        submission: { select: { studentId: true, organizationId: true, assignment: { select: { title: true } } } },
      },
    });
    const found = new Set(rows.map((r) => r.submissionId));
    const out: PublishResult = { published: [], alreadyPublished: [], blocked: [] };
    const targets: { userId: string; organizationId: string; title: string; submissionId: string }[] = [];
    for (const id of submissionIds ?? []) {
      if (!found.has(id)) out.blocked.push({ submissionId: id, reason: 'NOT_FOUND' });
    }

    for (const ev of rows) {
      if (ev.reviewStatus === 'PUBLISHED') {
        out.alreadyPublished.push(ev.submissionId);
        continue;
      }
      if (ev.reviewStatus !== 'APPROVED' && !force) {
        out.blocked.push({ submissionId: ev.submissionId, reason: 'NOT_APPROVED' });
        continue;
      }
      const now = new Date();
      // Conditional on status: a concurrent publisher makes this count 0, so only one caller notifies.
      const res = await tx.submissionEvaluation.updateMany({
        where: { id: ev.id, reviewStatus: force ? { not: 'PUBLISHED' } : 'APPROVED' },
        data: {
          reviewStatus: 'PUBLISHED',
          publishedAt: now,
          publishedBy: actorId,
          ...(ev.reviewStatus !== 'APPROVED' ? { reviewedBy: actorId, reviewedAt: now } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        out.alreadyPublished.push(ev.submissionId);
        continue;
      }
      await tx.studentSubmission.update({ where: { id: ev.submissionId }, data: { status: 'RESULT_PUBLISHED' } });
      await tx.evaluationRevision.create({
        data: {
          evaluationId: ev.id,
          before: snapshot(ev) as unknown as Prisma.InputJsonValue,
          after: { ...snapshot(ev), reviewStatus: 'PUBLISHED', version: ev.version + 1 } as unknown as Prisma.InputJsonValue,
          actorId,
          reason: ev.reviewStatus !== 'APPROVED' ? 'Published with force (not approved)' : 'Published',
          kind: 'PUBLISH',
          fromVersion: ev.version,
          toVersion: ev.version + 1,
        },
      });
      out.published.push(ev.submissionId);
      targets.push({
        userId: ev.submission.studentId,
        organizationId: ev.submission.organizationId,
        title: ev.submission.assignment?.title ?? 'your assessment',
        submissionId: ev.submissionId,
      });
    }
    return { result: out, notifyTargets: targets };
  });

  await Promise.all(
    notifyTargets.map((t) => AnalyticsService.invalidateStudentPerformance(t.userId, t.organizationId)),
  );

  // Post-commit: a notification failure must never undo or block a successful publish.
  await Promise.all(
    notifyTargets.map((t) =>
      sendNotification({
        userId: t.userId,
        organizationId: t.organizationId,
        title: 'Your result is published',
        message: `Your result for "${t.title}" is now available.`,
        type: 'GRADE_PUBLISHED',
      }).catch((err) => logger.warn({ err, submissionId: t.submissionId }, '[publish] notification failed')),
    ),
  );

  return result;
}

// ───────────────────────────── student reads ─────────────────────────────

function toStudentResult(ev: any) {
  const criteria = normalizeCriteria(ev.criteriaGrades).map((c) => ({
    criterionId: c.criterionId,
    criterionName: c.criterionName,
    score: c.score,
    maxScore: Number.isFinite(c.maxScore) ? c.maxScore : null,
    feedback: c.teacherComment ?? c.explanation ?? '',
  }));
  return {
    submissionId: ev.submissionId,
    assignmentId: ev.submission.assignmentId,
    assignmentTitle: ev.submission.assignment?.title ?? null,
    score: ev.score,
    totalMarks: ev.totalMarks,
    feedback: ev.teacherFeedback ?? ev.generalFeedback ?? '',
    criteria,
    publishedAt: ev.publishedAt,
  };
}

const studentInclude = {
  submission: { select: { assignmentId: true, assignment: { select: { title: true } } } },
} as const;

function publishedOwnWhere(studentId: string, organizationId: string): Prisma.SubmissionEvaluationWhereInput {
  return {
    reviewStatus: 'PUBLISHED',
    publishedAt: { not: null },
    submission: { studentId, organizationId },
  };
}

export async function listMyPublishedResults(studentId: string, organizationId: string, page: number, pageSize: number) {
  const where = publishedOwnWhere(studentId, organizationId);
  const [total, rows] = await Promise.all([
    prisma.submissionEvaluation.count({ where }),
    prisma.submissionEvaluation.findMany({
      where,
      orderBy: { publishedAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: studentInclude,
    }),
  ]);
  return {
    data: rows.map(toStudentResult),
    meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  };
}

export async function getMyPublishedResult(studentId: string, organizationId: string, submissionId: string) {
  const ev = await prisma.submissionEvaluation.findFirst({
    where: { ...publishedOwnWhere(studentId, organizationId), submissionId },
    include: studentInclude,
  });
  if (!ev) throw ApiError.notFound('Result not found');
  return toStudentResult(ev);
}

// ───────────────────────────── metrics ─────────────────────────────

export interface MetricRow {
  score: number;
  totalMarks: number;
  aiScore: number | null;
  isOverridden: boolean;
  reviewStatus: string;
  aiEvaluatedAt: Date;
  reviewedAt: Date | null;
}

export function computeReviewMetrics(rows: MetricRow[]) {
  const reviewed = rows.filter((r) => r.reviewStatus === 'APPROVED' || r.reviewStatus === 'PUBLISHED');
  const comparable = reviewed.filter((r) => r.aiScore != null);
  const unchanged = comparable.filter((r) => !r.isOverridden && Math.abs(r.score - (r.aiScore as number)) < 1e-9);
  const deltas = comparable.map((r) => Math.abs(r.score - (r.aiScore as number)));
  const pctDeltas = comparable
    .filter((r) => r.totalMarks > 0)
    .map((r) => (Math.abs(r.score - (r.aiScore as number)) / r.totalMarks) * 100);
  const mins = reviewed
    .filter((r) => r.reviewedAt)
    .map((r) => Math.max(0, (r.reviewedAt!.getTime() - r.aiEvaluatedAt.getTime()) / 60000));
  const mean = (a: number[]) => (a.length ? round2(a.reduce((s, n) => s + n, 0) / a.length) : null);
  return {
    evaluated: rows.length,
    reviewed: reviewed.length,
    published: rows.filter((r) => r.reviewStatus === 'PUBLISHED').length,
    acceptedUnchanged: unchanged.length,
    acceptedUnchangedPct: comparable.length ? round2((unchanged.length / comparable.length) * 100) : null,
    meanAbsDelta: mean(deltas),
    meanAbsDeltaPct: mean(pctDeltas),
    avgReviewMinutes: mean(mins),
  };
}

export async function getReviewMetrics(assignmentId: string, org: OrgFilter) {
  const rows = await prisma.submissionEvaluation.findMany({
    where: { submission: { assignmentId, ...org } },
    select: {
      score: true,
      totalMarks: true,
      aiScore: true,
      isOverridden: true,
      reviewStatus: true,
      aiEvaluatedAt: true,
      reviewedAt: true,
    },
  });
  return computeReviewMetrics(rows);
}
