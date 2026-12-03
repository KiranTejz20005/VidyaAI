import { Request, Response } from 'express';
import { ClassInsightService } from '../services/class-insight.service';
import { sendSuccess, sendError } from '../utils/api-response.util';
import prisma from '../config/prisma';
import { getRequestOrgId } from '../security/request-context';

/** Tenant from the verified token (sentinel/no-org resolves to ''), never `activeOrganizationId` for non-super-admins. */
function requestOrgId(req: Request): string {
  return getRequestOrgId(req) ?? '';
}

export const getAssignedClasses = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.id;
  if (!userId) {
    sendError(res, 401, 'Authentication required', { errorCode: 'UNAUTHORIZED' });
    return;
  }
  const organizationId = requestOrgId(req);

  const classes = await ClassInsightService.getAssignedClasses(organizationId, userId);
  sendSuccess(res, classes, { message: 'Assigned classes retrieved' });
};

export const getDashboardInsights = async (req: Request, res: Response): Promise<void> => {
  const { classId } = req.query;
  const userId = req.user?.id;
  if (!userId) {
    sendError(res, 401, 'Authentication required', { errorCode: 'UNAUTHORIZED' });
    return;
  }
  const organizationId = requestOrgId(req);

  if (!classId || typeof classId !== 'string') {
    sendError(res, 400, 'classId query parameter is required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  try {
    const dashboard = await ClassInsightService.getDashboardInsights(organizationId, userId, classId);
    sendSuccess(res, dashboard, { message: 'Dashboard insights retrieved' });
  } catch (error: any) {
    sendError(res, 403, error.message || 'Failed to retrieve insights', { errorCode: 'UNAUTHORIZED' });
  }
};

/**
 * POST /v1/insights/class
 * Generates proactive class performance insights.
 */
export const generateProactiveInsights = async (req: Request, res: Response): Promise<void> => {
  const { subject } = req.body;
  const userId = req.user?.id;
  if (!userId) {
    sendError(res, 401, 'Authentication required', { errorCode: 'UNAUTHORIZED' });
    return;
  }
  const organizationId = requestOrgId(req);

  if (!subject || typeof subject !== 'string' || subject.length > 200) {
    sendError(res, 400, 'subject is required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const report = await ClassInsightService.generateProactiveInsights(organizationId, userId, subject);

  if (!report) {
    sendError(res, 404, 'No quiz data found for this subject', { errorCode: 'NO_DATA' });
    return;
  }

  sendSuccess(res, report, { message: 'Class insights generated' }, 201);
};

/**
 * GET /v1/insights/reports
 * Lists all academic reports for the authenticated user's organisation.
 */
export const listReports = async (req: Request, res: Response): Promise<void> => {
  const organizationId = requestOrgId(req);

  // Without an organization there is nothing to list — never fall back to every tenant's reports.
  if (!organizationId) {
    sendSuccess(res, [], { message: 'Reports retrieved' });
    return;
  }

  const reports = await prisma.academicReport.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  sendSuccess(res, reports, { message: 'Reports retrieved' });
};
