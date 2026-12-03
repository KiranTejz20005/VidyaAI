import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { asyncHandler } from '../utils/async-handler';
import * as Controller from '../controllers/feedback-regression.controller';

const router = Router();

router.use(authenticate);
router.use(authorize(['SUPER_ADMIN', 'ADMIN']));

router.post('/sync', asyncHandler(Controller.syncRegression));
router.get('/', asyncHandler(Controller.listRegression));

export default router;
