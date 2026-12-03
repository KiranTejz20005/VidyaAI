import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';

const TUTOR_TARGET = 'tutor_message';
const MAX_SYNC = 500;

export interface RegressionScope {
  /** null/undefined = platform-wide (SUPER_ADMIN without an org). */
  organizationId?: string | null;
}

export interface SyncResult {
  created: number;
  skipped: number;
}

/** Ratings are POSITIVE/NEGATIVE today; numeric 1-2 is accepted defensively. */
export function isLowRating(rating: unknown): boolean {
  if (typeof rating === 'number') return rating <= 2;
  const value = String(rating ?? '').trim().toUpperCase();
  if (value === 'NEGATIVE') return true;
  const n = Number(value);
  return Number.isFinite(n) && value !== '' && n <= 2;
}

function failureReason(comment: string | null | undefined, tags: string[]): string | null {
  const parts = [tags.length ? `Tags: ${tags.join(', ')}` : '', comment?.trim() ?? ''].filter(Boolean);
  return parts.length ? parts.join(' | ') : null;
}

/**
 * Turn NEGATIVE tutor-message feedback into regression cases. Idempotent:
 * each AiFeedback row maps to at most one case (unique feedbackId).
 */
export async function syncFeedbackRegressionCases(scope: RegressionScope = {}): Promise<SyncResult> {
  const feedback = await prisma.aiFeedback.findMany({
    where: {
      targetType: TUTOR_TARGET,
      rating: 'NEGATIVE',
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    },
    orderBy: { createdAt: 'asc' },
    take: MAX_SYNC,
  });
  if (feedback.length === 0) return { created: 0, skipped: 0 };

  const existing = await prisma.feedbackRegressionCase.findMany({
    where: { feedbackId: { in: feedback.map((f) => f.id) } },
    select: { feedbackId: true },
  });
  const seen = new Set(existing.map((c) => c.feedbackId));

  let created = 0;
  let skipped = 0;

  for (const fb of feedback) {
    if (seen.has(fb.id) || !isLowRating(fb.rating)) {
      skipped++;
      continue;
    }

    const message = await prisma.tutorMessage.findUnique({
      where: { id: fb.targetId },
      include: { session: { select: { id: true, organizationId: true } } },
    });
    if (!message || message.role !== 'ASSISTANT') {
      skipped++;
      continue;
    }

    const orgId = fb.organizationId ?? message.session?.organizationId ?? null;
    // Never leak across tenants: a scoped sync only accepts its own org.
    if (scope.organizationId && orgId !== scope.organizationId) {
      skipped++;
      continue;
    }

    const question = await prisma.tutorMessage.findFirst({
      where: { sessionId: message.sessionId, role: 'USER', createdAt: { lte: message.createdAt } },
      orderBy: { createdAt: 'desc' },
    });
    if (!question) {
      skipped++;
      continue;
    }

    try {
      await prisma.feedbackRegressionCase.create({
        data: {
          feedbackId: fb.id,
          organizationId: orgId,
          messageId: message.id,
          sessionId: message.sessionId,
          question: question.content,
          answer: message.content,
          context: (message.ragReferences as Prisma.InputJsonValue | null) ?? Prisma.JsonNull,
          failureReason: failureReason(fb.comment, fb.tags ?? []),
          tags: fb.tags ?? [],
        },
      });
      created++;
    } catch (err) {
      // A concurrent sync won the unique feedbackId: treat as already present.
      if ((err as { code?: string }).code === 'P2002') skipped++;
      else throw err;
    }
  }

  return { created, skipped };
}

export async function listFeedbackRegressionCases(scope: RegressionScope = {}, limit = 50, offset = 0) {
  const where = scope.organizationId ? { organizationId: scope.organizationId } : {};
  const [items, total] = await Promise.all([
    prisma.feedbackRegressionCase.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
      skip: Math.max(offset, 0),
    }),
    prisma.feedbackRegressionCase.count({ where }),
  ]);
  return { items, total };
}
