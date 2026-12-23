import { Request, Response } from 'express';
import prisma from '../config/prisma';
import { logger } from '../utils/logger';
import { requireRequestOrgId, getRequestUserId, isStudentRole } from '../security/request-context';
import { z } from 'zod';
import {
  ATTENDANCE_STATUSES,
  AttendanceError,
  attendanceDay,
  attendanceRate,
  countsAsPresent,
  getRegister,
  listAttendanceClasses,
  saveRegister,
} from '../services/attendance.service';

const registerRecord = z.object({
  studentId: z.string().min(1),
  status: z.enum(ATTENDANCE_STATUSES),
  topics: z.array(z.string().max(200)).max(50).optional(),
});
const subjectSchema = z.string().trim().max(120).nullish();

const saveRegisterSchema = z.object({
  classId: z.string().min(1, 'Choose a class'),
  date: z.string(),
  subject: subjectSchema,
  adminOverride: z.boolean().optional(),
  records: z.array(registerRecord).min(1).max(500),
});

const markAttendanceSchema = z.object({
  classId: z.string().min(1),
  date: z.string(),
  subject: subjectSchema,
  adminOverride: z.boolean().optional(),
  attendance: z.array(registerRecord).min(1).max(500),
});

const registerQuerySchema = z.object({
  classId: z.string().min(1, 'Choose a class'),
  date: z.string(),
  subject: z.string().max(120).optional(),
});

function sendAttendanceError(res: Response, error: unknown, action: string): void {
  if (error instanceof AttendanceError) {
    res.status(error.status).json({
      success: false,
      error: error.message,
      errorCode: error.code,
      ...(error.code === 'ATTENDANCE_LOCKED' ? { requiresAdminOverride: true } : {}),
    });
    return;
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({ success: false, error: error.issues[0]?.message ?? 'Invalid request' });
    return;
  }
  logger.error({ err: error }, `[Attendance:${action}] failed`);
  res.status(500).json({ success: false, error: 'Attendance could not be processed. Please try again.' });
}

/** Changing a past date takes both an administrator and an explicit request to do so. */
const mayOverride = (req: Request, requested?: boolean): boolean =>
  requested === true && ['ADMIN', 'SUPER_ADMIN'].includes(String(req.user?.role).toUpperCase());

export const listClasses = async (req: Request, res: Response): Promise<void> => {
  const data = await listAttendanceClasses(requireRequestOrgId(req), getRequestUserId(req));
  res.json({ success: true, data });
};

export const getClassRegister = async (req: Request, res: Response): Promise<void> => {
  const organizationId = requireRequestOrgId(req);
  try {
    const query = registerQuerySchema.parse(req.query);
    res.json({ success: true, data: await getRegister({ organizationId, ...query }) });
  } catch (error) {
    sendAttendanceError(res, error, 'register');
  }
};

export const saveClassRegister = async (req: Request, res: Response): Promise<void> => {
  const organizationId = requireRequestOrgId(req);
  try {
    const { adminOverride, ...body } = saveRegisterSchema.parse(req.body);
    const count = await saveRegister({
      ...body,
      organizationId,
      recordedById: getRequestUserId(req),
      adminOverride: mayOverride(req, adminOverride),
    });
    res.json({ success: true, count, message: 'Attendance recorded successfully' });
  } catch (error) {
    sendAttendanceError(res, error, 'save');
  }
};

/** POST /attendance/mark: the same register with the field names older clients use. */
export const markAttendance = async (req: Request, res: Response): Promise<void> => {
  const organizationId = requireRequestOrgId(req);
  try {
    const { attendance, adminOverride, ...body } = markAttendanceSchema.parse(req.body);
    const count = await saveRegister({
      ...body,
      records: attendance,
      organizationId,
      recordedById: getRequestUserId(req),
      adminOverride: mayOverride(req, adminOverride),
    });
    res.json({ success: true, count });
  } catch (error) {
    sendAttendanceError(res, error, 'mark');
  }
};

export const getAttendanceStatus = async (req: Request, res: Response): Promise<void> => {
  const organizationId = requireRequestOrgId(req);
  try {
    const { classId, subject } = req.query;
    const record = await prisma.attendanceRecord.findFirst({
      where: {
        organizationId,
        date: attendanceDay(req.query.date),
        ...(typeof classId === 'string' ? { classId } : {}),
        ...(typeof subject === 'string' ? { subject } : {}),
      },
      select: { id: true },
    });
    res.json({ success: true, alreadyTaken: Boolean(record) });
  } catch (error) {
    sendAttendanceError(res, error, 'status');
  }
};

export const getStudentAttendance = async (req: Request, res: Response): Promise<void> => {
  try {
    const orgId = requireRequestOrgId(req);
    const studentId = getRequestUserId(req);
    
    // Allow teacher to request specific student's attendance if query param provided
    // Students may only read their own attendance; staff may read any student of their organization
    // (the query below is always confined to the caller's organization).
    const targetStudentId = req.query.studentId && !isStudentRole(req.user?.role)
      ? String(req.query.studentId)
      : studentId;

    const monthStr = req.query.month as string;
    const yearStr = req.query.year as string;
    
    let dateFilter = {};
    let prevDateFilter = {};
    
    if (monthStr && yearStr) {
      const year = parseInt(yearStr, 10);
      const month = parseInt(monthStr, 10);
      const startDate = new Date(Date.UTC(year, month, 1));
      const endDate = new Date(Date.UTC(year, month + 1, 1));
      
      dateFilter = {
        date: {
          gte: startDate,
          lt: endDate,
        }
      };
      
      const prevStartDate = new Date(Date.UTC(year, month - 1, 1));
      
      prevDateFilter = {
        date: {
          gte: prevStartDate,
          lt: startDate,
        }
      };
    }

    const records = await prisma.attendanceRecord.findMany({
      where: { studentId: targetStudentId, organizationId: orgId, ...dateFilter },
      include: {
        class: { select: { grade: true, section: true } },
      },
      orderBy: { date: 'desc' },
    });

    let previousTotalClasses = 0;
    
    if (monthStr && yearStr) {
      const prevRecords = await prisma.attendanceRecord.findMany({
         where: { studentId: targetStudentId, organizationId: orgId, ...prevDateFilter },
         select: { id: true }
      });
      previousTotalClasses = prevRecords.length;
    }

    const totalClasses = records.length;
    const presentClasses = records.filter((r) => countsAsPresent(r.status)).length;
    
    const diffFromLastMonth = totalClasses - previousTotalClasses;

    // Group by subject
    const subjectStats: Record<string, { total: number, present: number }> = {};
    records.forEach(r => {
      const subject = r.subject || 'General';
      if (!subjectStats[subject]) {
        subjectStats[subject] = { total: 0, present: 0 };
      }
      subjectStats[subject].total++;
      if (countsAsPresent(r.status)) {
        subjectStats[subject].present++;
      }
    });

    const subjectAttendance = Object.entries(subjectStats).map(([subject, stats]) => ({
      subject,
      percentage: Math.round((stats.present / stats.total) * 100)
    }));

    res.json({
      success: true,
      data: {
        records,
        stats: {
          totalClasses,
          presentClasses,
          percentage: attendanceRate(records),
          diffFromLastMonth,
          subjectAttendance
        }
      }
    });
  } catch (error: any) {
    logger.error(`[Attendance:studentView] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch attendance' });
  }
};

const leaveApplicationSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  subject: z.string().min(1, 'Subject is required'),
  body: z.string().min(1, 'Reason is required'),
  duration: z.string().min(1, 'Duration is required'),
});

export const submitLeaveApplication = async (req: Request, res: Response): Promise<void> => {
  try {
    const orgId = requireRequestOrgId(req);
    const studentId = getRequestUserId(req);
    const parsed = leaveApplicationSchema.parse(req.body);

    const application = await prisma.leaveApplication.create({
      data: {
        studentId,
        organizationId: orgId,
        title: parsed.title,
        subject: parsed.subject,
        body: parsed.body,
        duration: parsed.duration,
        status: 'PENDING',
      }
    });

    res.json({ success: true, data: application });
  } catch (error: any) {
    logger.error(`[Attendance:submitLeave] ${error}`);
    res.status(400).json({ success: false, error: error.message || 'Failed to submit leave application' });
  }
};

export const getLeaveApplications = async (req: Request, res: Response): Promise<void> => {
  try {
    const orgId = requireRequestOrgId(req);
    const studentId = getRequestUserId(req);

    const applications = await prisma.leaveApplication.findMany({
      where: {
        studentId,
        organizationId: orgId
      },
      orderBy: { createdAt: 'desc' },
      take: 5
    });

    res.json({ success: true, data: applications });
  } catch (error: any) {
    logger.error(`[Attendance:getLeaveApplications] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch leave applications' });
  }
};

export const getTeacherLeaveApplications = async (req: Request, res: Response): Promise<void> => {
  try {
    const orgId = requireRequestOrgId(req);
    const applications = await prisma.leaveApplication.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      include: {
        student: {
          select: { firstName: true, lastName: true, email: true, avatar: true },
        },
      },
    });

    const formatted = applications.map((app: any) => ({
      id: app.id,
      title: app.title,
      subject: app.subject,
      body: app.body,
      status: app.status,
      duration: app.duration,
      createdAt: app.createdAt,
      student: {
        name: app.student ? `${app.student.firstName} ${app.student.lastName}` : 'Student',
        email: app.student?.email || '',
        avatarUrl: app.student?.avatar || undefined,
      },
    }));

    res.json({ success: true, data: formatted });
  } catch (error: any) {
    logger.error(`[Attendance:getTeacherLeave] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch leave requests' });
  }
};

export const updateLeaveStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['APPROVED', 'REJECTED', 'PENDING'].includes(status)) {
      res.status(400).json({ success: false, error: 'Invalid status' });
      return;
    }

    const orgId = requireRequestOrgId(req);
    const existing = await prisma.leaveApplication.findFirst({
      where: { id, organizationId: orgId },
      select: { id: true },
    });
    if (!existing) {
      res.status(404).json({ success: false, error: 'Leave application not found' });
      return;
    }

    const updated = await prisma.leaveApplication.update({
      where: { id: existing.id },
      data: { status },
    });

    res.json({ success: true, data: updated });
  } catch (error: any) {
    logger.error(`[Attendance:updateLeaveStatus] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to update leave request status' });
  }
};

