import { Router, type Request, type Response, type NextFunction } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { authenticate, requireOrganizationScope } from '../../middlewares/auth.middleware';
import { validate } from '../../middlewares/validate.middleware';
import { requireRole } from '../../security/role.middleware';
import { requirePermission } from '../../security/access-control';
import { PERMISSIONS } from '../../security/permissions';
import { isAdminRole } from '../../security/request-context';
import {
  getQueue,
  getMetrics,
  overrideCriteria,
  approveSubmission,
  approveBulk,
  publishAssignment,
  publishSubmission,
  listMyResults,
  getMyResult,
} from './review.controller';
import {
  reviewAssignmentParamSchema,
  reviewQueueQuerySchema,
  criteriaOverrideSchema,
  approveSubmissionSchema,
  bulkApproveSchema,
  publishAssignmentSchema,
  publishSubmissionSchema,
  myResultsQuerySchema,
  myResultParamSchema,
} from './review.validators';

/** Mounted at /grading/review. Staff review/publish flow plus the student's published-results reads. */
const router = Router();

const staff = requireRole('TEACHER', 'FACULTY', 'ADMIN', 'SUPER_ADMIN');
const teacherGradePermission = requirePermission(PERMISSIONS.GRADE_ASSESSMENT);
// Org admins review/publish without holding GRADE_ASSESSMENT; teachers must have it.
const gradePermission = (req: Request, res: Response, next: NextFunction) =>
  isAdminRole(req.user?.role) ? next() : teacherGradePermission(req, res, next);
const studentOnly = requireRole('STUDENT');

router.use(authenticate);
router.use(requireOrganizationScope());

// ── student ──
router.get('/my-results', studentOnly, validate(myResultsQuerySchema), asyncHandler(listMyResults));
router.get('/my-results/:submissionId', studentOnly, validate(myResultParamSchema), asyncHandler(getMyResult));

// ── staff ──
router.get('/assessments/:assignmentId/queue', staff, gradePermission, validate(reviewQueueQuerySchema), asyncHandler(getQueue));
router.get('/assessments/:assignmentId/metrics', staff, gradePermission, validate(reviewAssignmentParamSchema), asyncHandler(getMetrics));
router.post('/assessments/:assignmentId/approve', staff, gradePermission, validate(bulkApproveSchema), asyncHandler(approveBulk));
router.post('/assessments/:assignmentId/publish', staff, gradePermission, validate(publishAssignmentSchema), asyncHandler(publishAssignment));
router.patch('/submissions/:submissionId/criteria', staff, gradePermission, validate(criteriaOverrideSchema), asyncHandler(overrideCriteria));
router.post('/submissions/:submissionId/approve', staff, gradePermission, validate(approveSubmissionSchema), asyncHandler(approveSubmission));
router.post('/submissions/:submissionId/publish', staff, gradePermission, validate(publishSubmissionSchema), asyncHandler(publishSubmission));

export default router;
