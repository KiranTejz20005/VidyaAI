import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { asyncHandler } from '../utils/async-handler';
import * as MeetingController from '../controllers/meeting.controller';

const router = Router();

router.use(authenticate);
const staff = ['TEACHER', 'FACULTY', 'ADMIN', 'SUPER_ADMIN'];
router.use(authorize(['STUDENT', ...staff]));

router.get('/', asyncHandler(MeetingController.getMeetings));
router.post('/', authorize(staff), asyncHandler(MeetingController.createMeeting));

export default router;
