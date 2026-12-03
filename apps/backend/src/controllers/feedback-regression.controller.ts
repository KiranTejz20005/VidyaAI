import { Request, Response } from 'express';
import { z } from 'zod';
import { listFeedbackRegressionCases, syncFeedbackRegressionCases } from '../services/feedback-regression.service';

const scopeOf = (req: Request) => ({ organizationId: req.user!.organizationId ?? null });

const listSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const syncRegression = async (req: Request, res: Response) => {
  const result = await syncFeedbackRegressionCases(scopeOf(req));
  res.status(200).json({ status: 'success', data: result });
};

export const listRegression = async (req: Request, res: Response) => {
  const { limit, offset } = listSchema.parse(req.query);
  const data = await listFeedbackRegressionCases(scopeOf(req), limit, offset);
  res.status(200).json({ status: 'success', data });
};
