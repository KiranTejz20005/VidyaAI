import { Request, Response } from 'express';
import { z } from 'zod';
import { FEEDBACK_TARGET_TYPES } from '../services/feedback.service';
import { getFeedbackSummary, getLowRatedFeedback, type FeedbackAdminFilters } from '../services/feedback-admin.service';
import { getRequestOrgId, isSuperAdmin, requireRequestOrgId } from '../security/request-context';

const DEFAULT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const baseQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  targetType: z.enum(FEEDBACK_TARGET_TYPES).optional(),
  organizationId: z.string().trim().min(1).max(64).optional(),
});

const lowRatedQuery = baseQuery.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  promptTemplateId: z.string().trim().min(1).max(64).optional(),
  promptVersionId: z.string().trim().min(1).max(64).optional(),
  model: z.string().trim().min(1).max(128).optional(),
  tag: z.string().trim().min(1).max(40).optional(),
  hasComment: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

/** ADMIN is pinned to their own org (query ignored); SUPER_ADMIN may pick one, or see everything. */
function scopeOf(req: Request, requested?: string): string | undefined {
  if (isSuperAdmin(req.user?.role)) return requested ?? getRequestOrgId(req);
  return requireRequestOrgId(req);
}

function filtersOf(req: Request, q: z.infer<typeof baseQuery>): FeedbackAdminFilters {
  const to = q.to ?? new Date();
  const from = q.from ?? new Date(to.getTime() - DEFAULT_WINDOW_MS);
  return { organizationId: scopeOf(req, q.organizationId), from, to, targetType: q.targetType };
}

export const getSummary = async (req: Request, res: Response) => {
  const data = await getFeedbackSummary(filtersOf(req, baseQuery.parse(req.query)));
  res.status(200).json({ status: 'success', data });
};

export const getLowRated = async (req: Request, res: Response) => {
  const q = lowRatedQuery.parse(req.query);
  const data = await getLowRatedFeedback({
    ...filtersOf(req, q),
    page: q.page,
    limit: q.limit,
    promptTemplateId: q.promptTemplateId,
    promptVersionId: q.promptVersionId,
    model: q.model,
    tag: q.tag,
    hasComment: q.hasComment,
  });
  res.status(200).json({ status: 'success', data });
};
