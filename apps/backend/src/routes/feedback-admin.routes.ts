import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { asyncHandler } from '../utils/async-handler';
import * as FeedbackAdminController from '../controllers/feedback-admin.controller';

const router = Router();

router.use(authenticate);
router.use(authorize(['ADMIN', 'SUPER_ADMIN']));

router.get('/summary', asyncHandler(FeedbackAdminController.getSummary));
router.get('/low-rated', asyncHandler(FeedbackAdminController.getLowRated));

export default router;
