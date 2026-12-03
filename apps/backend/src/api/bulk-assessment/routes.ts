import { Router } from 'express';
import { authenticate, requireOrganizationScope } from '../../middlewares/auth.middleware';
import { validate } from '../../middlewares/validate.middleware';
import { requireRole } from '../../security/role.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { bulkJobIdParamSchema, bulkJobSubmissionParamSchema, listBulkJobsQuerySchema } from './validators';
import { cancelBulkJob, getBulkJob, listBulkJobs, retryBulkSubmissionHandler } from './controller';

const router = Router();

router.use(authenticate);
router.use(requireOrganizationScope());
router.use(requireRole('TEACHER', 'FACULTY', 'ADMIN', 'SUPER_ADMIN'));

router.get('/jobs', validate(listBulkJobsQuerySchema), asyncHandler(listBulkJobs));
router.get('/jobs/:jobId', validate(bulkJobIdParamSchema), asyncHandler(getBulkJob));
router.post('/jobs/:jobId/cancel', validate(bulkJobIdParamSchema), asyncHandler(cancelBulkJob));
router.post(
  '/jobs/:jobId/submissions/:submissionId/retry',
  validate(bulkJobSubmissionParamSchema),
  asyncHandler(retryBulkSubmissionHandler),
);

export default router;
