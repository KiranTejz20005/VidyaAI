import { Request, Response } from 'express';
import { z } from 'zod';
import { realOrgId } from '../security/request-context';
import { FEEDBACK_TARGET_TYPES, getMyFeedback, submitFeedback } from '../services/feedback.service';

const targetSchema = z.object({
  targetType: z.enum(FEEDBACK_TARGET_TYPES),
  targetId: z.string().trim().min(1).max(128),
});

const submitSchema = targetSchema.extend({
  rating: z.enum(['POSITIVE', 'NEGATIVE']),
  tags: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  comment: z.string().trim().max(2000).optional(),
});

const actorOf = (req: Request) => ({ id: req.user!.id, organizationId: realOrgId(req.user!.organizationId) ?? null });

export const createFeedback = async (req: Request, res: Response) => {
  const input = submitSchema.parse(req.body);
  const feedback = await submitFeedback(actorOf(req), input);
  res.status(201).json({ status: 'success', data: feedback });
};

export const getFeedback = async (req: Request, res: Response) => {
  const { targetType, targetId } = targetSchema.parse(req.query);
  const feedback = await getMyFeedback(actorOf(req), targetType, targetId);
  res.status(200).json({ status: 'success', data: feedback });
};
