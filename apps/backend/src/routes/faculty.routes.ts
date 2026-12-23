import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import prisma from '../config/prisma';
import { requireRequestOrgId } from '../security/request-context';
import { attendanceRate } from '../services/attendance.service';

const router = Router();

router.use(authenticate);
router.use(authorize(['FACULTY']));

// Faculty Dashboard Stats
router.get('/dashboard/stats', asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }

  const orgId = requireRequestOrgId(req);

  const [totalTeachers, totalStudents, activeClasses, ongoingExams] = await Promise.all([
    prisma.user.count({
      where: { role: 'TEACHER', organizationId: orgId },
    }),
    prisma.user.count({
      where: { role: 'STUDENT', organizationId: orgId },
    }),
    prisma.class.count({
      where: { organizationId: orgId },
    }),
    prisma.assignment.count({
      where: { status: 'ACTIVE', organizationId: orgId },
    }),
  ]);

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const attendance = await prisma.attendanceRecord.findMany({
    where: { organizationId: orgId, date: { gte: thirtyDaysAgo } },
    select: { status: true },
  });
  const averageAttendance = attendanceRate(attendance);

  res.json({
    success: true,
    data: {
      totalTeachers,
      totalStudents,
      activeClasses,
      averageAttendance,
      ongoingExams,
    },
  });
}));

export default router;
