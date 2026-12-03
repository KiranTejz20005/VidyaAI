import { z } from 'zod';

const uuid = z.string().uuid();

export const reviewAssignmentParamSchema = z.object({ params: z.object({ assignmentId: uuid }) });
export const reviewSubmissionParamSchema = z.object({ params: z.object({ submissionId: uuid }) });

export const reviewQueueQuerySchema = z.object({
  params: z.object({ assignmentId: uuid }),
  query: z.object({
    status: z.enum(['PENDING_REVIEW', 'APPROVED', 'PUBLISHED', 'ALL']).default('PENDING_REVIEW'),
    flaggedOnly: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  }),
});

export const criteriaOverrideSchema = z.object({
  params: z.object({ submissionId: uuid }),
  body: z.object({
    expectedVersion: z.number().int().min(1),
    reason: z.string().max(2000).optional(),
    criteria: z
      .array(
        z
          .object({
            criterionId: z.string().min(1),
            score: z.number().finite().min(0).optional(),
            comment: z.string().max(4000).optional(),
          })
          .refine((c) => c.score !== undefined || c.comment !== undefined, 'score or comment is required'),
      )
      .min(1)
      .max(100),
  }),
});

export const approveSubmissionSchema = z.object({
  params: z.object({ submissionId: uuid }),
  body: z.object({ expectedVersion: z.number().int().min(1).optional() }).default({}),
});

export const bulkApproveSchema = z.object({
  params: z.object({ assignmentId: uuid }),
  body: z.object({
    submissionIds: z.array(uuid).min(1).max(200),
    skipFlagged: z.boolean().default(true),
  }),
});

export const publishAssignmentSchema = z.object({
  params: z.object({ assignmentId: uuid }),
  body: z.object({ force: z.boolean().default(false) }).default({}),
});

export const publishSubmissionSchema = z.object({
  params: z.object({ submissionId: uuid }),
  body: z.object({ force: z.boolean().default(false) }).default({}),
});

export const myResultsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  }),
});

export const myResultParamSchema = z.object({ params: z.object({ submissionId: uuid }) });
