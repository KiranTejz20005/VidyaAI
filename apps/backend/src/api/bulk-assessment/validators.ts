import { z } from 'zod';

export const bulkJobIdParamSchema = z.object({
  params: z.object({ jobId: z.string().uuid() }),
});

export const bulkJobSubmissionParamSchema = z.object({
  params: z.object({ jobId: z.string().uuid(), submissionId: z.string().uuid() }),
});

export const listBulkJobsQuerySchema = z.object({
  query: z.object({
    assignmentId: z.string().uuid(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }),
});
