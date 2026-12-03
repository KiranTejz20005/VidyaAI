import { Router } from 'express';
import { authenticate } from '../middlewares/auth.middleware';
import { asyncHandler } from '../utils/async-handler';
import { feedbackSubmitRateLimiter } from '../middlewares/rate-limit.middleware';
import * as FeedbackController from '../controllers/feedback.controller';

const router = Router();

router.use(authenticate);

router.post('/', feedbackSubmitRateLimiter, asyncHandler(FeedbackController.createFeedback));
router.get('/mine', asyncHandler(FeedbackController.getFeedback));

export default router;
