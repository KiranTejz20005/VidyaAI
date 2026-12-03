import prisma from '../config/prisma';
import { ForbiddenError, NotFoundError } from '../api/common/errors';
import { logger } from '../utils/logger';

export const FEEDBACK_TARGET_TYPES = ['tutor_message', 'lesson_plan', 'ai_generation'] as const;
export type FeedbackTargetType = (typeof FEEDBACK_TARGET_TYPES)[number];
export type FeedbackRating = 'POSITIVE' | 'NEGATIVE';

export interface SubmitFeedbackInput {
  targetType: FeedbackTargetType;
  targetId: string;
  rating: FeedbackRating;
  tags?: string[];
  comment?: string;
}

interface Actor {
  id: string;
  organizationId?: string | null;
}

const clean = (value: string | undefined) => value?.trim() || null;

/** How far before the target a prompt execution may have run to be attributed to it. */
const ATTRIBUTION_WINDOW_MS = 15 * 60 * 1000;

interface ResolvedTarget {
  ownerId: string | null;
  organizationId: string | null;
  /** When the AI output was produced, for attributing a prompt execution. */
  producedAt: Date;
  fallbackModel?: string | null;
}

async function loadTarget(targetType: FeedbackTargetType, targetId: string): Promise<ResolvedTarget | null> {
  switch (targetType) {
    case 'tutor_message': {
      const msg = await prisma.tutorMessage.findUnique({
        where: { id: targetId },
        select: { createdAt: true, session: { select: { studentId: true, organizationId: true } } },
      });
      return msg
        ? { ownerId: msg.session.studentId, organizationId: msg.session.organizationId, producedAt: msg.createdAt }
        : null;
    }
    case 'lesson_plan': {
      const plan = await prisma.lessonPlan.findUnique({
        where: { id: targetId },
        select: { userId: true, organizationId: true, createdAt: true },
      });
      return plan ? { ownerId: plan.userId, organizationId: plan.organizationId, producedAt: plan.createdAt } : null;
    }
    case 'ai_generation': {
      const assignment = await prisma.assignment.findUnique({
        where: { id: targetId },
        select: { createdById: true, organizationId: true, updatedAt: true, generationMeta: true },
      });
      if (!assignment) return null;
      const meta = assignment.generationMeta as { providerName?: string | null } | null;
      return {
        ownerId: assignment.createdById,
        organizationId: assignment.organizationId,
        producedAt: assignment.updatedAt,
        fallbackModel: meta?.providerName ?? null,
      };
    }
  }
}

/** 404 when the target does not exist, 403 when the caller neither owns it nor shares its organization. */
export async function resolveFeedbackTarget(actor: Actor, targetType: FeedbackTargetType, targetId: string) {
  const target = await loadTarget(targetType, targetId);
  if (!target) throw new NotFoundError('Feedback target not found');
  const owns = target.ownerId === actor.id;
  const sameOrg = !!actor.organizationId && !!target.organizationId && actor.organizationId === target.organizationId;
  if (!owns && !sameOrg) throw new ForbiddenError('You cannot give feedback on this item');
  return target;
}

interface Attribution {
  promptTemplateId: string | null;
  promptVersionId: string | null;
  model: string | null;
}

/** Best effort: the author's latest successful prompt run shortly before the output was produced. */
async function lookupAttribution(target: ResolvedTarget): Promise<Attribution> {
  const empty: Attribution = { promptTemplateId: null, promptVersionId: null, model: target.fallbackModel ?? null };
  if (!target.ownerId) return empty;
  try {
    const exec = await prisma.promptExecution.findFirst({
      where: {
        userId: target.ownerId,
        status: 'SUCCESS',
        createdAt: {
          gte: new Date(target.producedAt.getTime() - ATTRIBUTION_WINDOW_MS),
          lte: new Date(target.producedAt.getTime() + 60_000),
        },
      },
      orderBy: { createdAt: 'desc' },
      select: { promptVersionId: true, modelName: true, promptVersion: { select: { templateId: true } } },
    });
    if (!exec) return empty;
    return {
      promptTemplateId: exec.promptVersion?.templateId ?? null,
      promptVersionId: exec.promptVersionId,
      model: exec.modelName ?? empty.model,
    };
  } catch (error) {
    logger.warn({ err: error }, '[feedback] prompt attribution lookup failed');
    return empty;
  }
}

/**
 * Record (or replace) the caller's feedback on one piece of AI output.
 * One row per user per target, so a changed mind updates instead of piling up.
 */
export async function submitFeedback(actor: Actor, input: SubmitFeedbackInput) {
  const target = await resolveFeedbackTarget(actor, input.targetType, input.targetId);
  const attribution = await lookupAttribution(target);
  const tags = [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
  const data = {
    organizationId: actor.organizationId ?? null,
    rating: input.rating,
    tags,
    comment: clean(input.comment),
    ...attribution,
  };

  const args = {
    where: {
      userId_targetType_targetId: { userId: actor.id, targetType: input.targetType, targetId: input.targetId },
    },
    create: { userId: actor.id, targetType: input.targetType, targetId: input.targetId, ...data },
    update: data,
    select: { id: true, targetType: true, targetId: true, rating: true, tags: true, comment: true, updatedAt: true },
  };
  try {
    return await prisma.aiFeedback.upsert(args);
  } catch (error) {
    // Two concurrent first-time submissions race on the unique key; the loser retries as an update.
    if ((error as { code?: string })?.code === 'P2002') return prisma.aiFeedback.upsert(args);
    throw error;
  }
}

/** The caller's own earlier feedback on a target, so the UI can show it as already answered. */
export async function getMyFeedback(actor: Actor, targetType: FeedbackTargetType, targetId: string) {
  return prisma.aiFeedback.findUnique({
    where: { userId_targetType_targetId: { userId: actor.id, targetType, targetId } },
    select: { rating: true, tags: true, comment: true },
  });
}
