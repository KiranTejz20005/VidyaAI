import { Request, Response } from 'express';
import { TeacherCopilotService } from '../services/teacher-copilot.service';
import { sendSuccess, sendError } from '../utils/api-response.util';
import prisma from '../config/prisma';
import { buildAccreditationReport } from '../services/obe/accreditation-report.service';
import {
  getRequestOrgId,
  getRequestUserId,
  isAdminRole,
  isSuperAdmin,
  requireRequestOrgId,
} from '../security/request-context';

/** Upper bound for free-text fields that are interpolated into LLM prompts. */
const MAX_FIELD = 500;
const MAX_INSTRUCTIONS = 4000;

/** True when every given value is absent or a string/number within `max` characters. */
function withinBounds(max: number, ...values: unknown[]): boolean {
  return values.every(
    (v) => v === undefined || v === null || ((typeof v === 'string' || typeof v === 'number') && String(v).length <= max),
  );
}

/**
 * Lesson plans the caller may change: their own, or (for an organization
 * admin) any plan of their own tenant. A SUPER_ADMIN is not tenant-confined.
 */
function canManageLessonPlan(
  req: Request,
  plan: { userId: string; organizationId: string | null },
): boolean {
  if (plan.userId === getRequestUserId(req)) return true;
  if (isSuperAdmin(req.user?.role)) return true;
  return isAdminRole(req.user?.role) && !!plan.organizationId && plan.organizationId === getRequestOrgId(req);
}

/**
 * Generated papers a caller may touch: confined to their tenant; teachers only
 * see papers of assignments they created, admins see the whole organization.
 */
function generatedPaperScope(req: Request): Record<string, unknown> {
  if (isSuperAdmin(req.user?.role) && !getRequestOrgId(req)) return {};
  const where: Record<string, unknown> = { organizationId: requireRequestOrgId(req) };
  if (!isAdminRole(req.user?.role)) {
    where.assignment = { createdById: getRequestUserId(req) };
  }
  return where;
}

/**
 * POST /v1/copilot/lesson-plan
 * Generates a RAG-grounded lesson plan.
 */
export const generateLessonPlan = async (req: Request, res: Response): Promise<void> => {
  const { subject, topic, duration, learningOutcomes } = req.body;
  const userId = getRequestUserId(req);
  const organizationId = getRequestOrgId(req) ?? '';

  if (!subject || !topic || !duration) {
    sendError(res, 400, 'subject, topic, and duration are required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }
  if (
    !withinBounds(MAX_FIELD, subject, topic, duration) ||
    (Array.isArray(learningOutcomes) && (learningOutcomes.length > 20 || !withinBounds(MAX_FIELD, ...learningOutcomes)))
  ) {
    sendError(res, 400, 'Input too long', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const plan = await TeacherCopilotService.generateLessonPlan(
    userId,
    organizationId,
    subject,
    topic,
    duration,
    Array.isArray(learningOutcomes) ? learningOutcomes : []
  );

  sendSuccess(res, plan, { message: 'Lesson plan generated' }, 201);
};

/**
 * GET /v1/copilot/lesson-plans
 * Retrieves a list of generated lesson plans.
 */
export const getLessonPlans = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);
  const organizationId = getRequestOrgId(req) ?? '';

  const plans = await prisma.lessonPlan.findMany({
    where: { userId, organizationId: organizationId || undefined },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  sendSuccess(res, plans, { message: 'Lesson plans retrieved' });
};

/**
 * DELETE /v1/copilot/lesson-plan/:id
 * Deletes a generated lesson plan.
 */
export const deleteLessonPlan = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  
  if (!id) {
    sendError(res, 400, 'Lesson plan ID is required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  // Ensure the user owns the lesson plan or is an admin (simplified ownership check)
  const plan = await prisma.lessonPlan.findUnique({ where: { id } });
  
  if (!plan) {
    sendError(res, 404, 'Lesson plan not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  // Out-of-scope plans (another tenant or another teacher) are reported as missing.
  if (!canManageLessonPlan(req, plan)) {
    sendError(res, 404, 'Lesson plan not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  await prisma.lessonPlan.delete({ where: { id } });

  sendSuccess(res, null, { message: 'Lesson plan deleted successfully' });
};

/**
 * Updates a generated lesson plan.
 */
export const updateLessonPlan = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  
  if (!id) {
    sendError(res, 400, 'Lesson plan ID is required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const plan = await prisma.lessonPlan.findUnique({ where: { id } });
  
  if (!plan) {
    sendError(res, 404, 'Lesson plan not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  if (!canManageLessonPlan(req, plan)) {
    sendError(res, 404, 'Lesson plan not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  const { title, subject, grade, duration, objectives, content, activities, assessments } = req.body;

  const updated = await prisma.lessonPlan.update({
    where: { id },
    data: {
      title: title ?? undefined,
      subject: subject ?? undefined,
      grade: grade ?? undefined,
      duration: duration ?? undefined,
      objectives: objectives ?? undefined,
      activities: activities ?? undefined,
      assessments: assessments ?? undefined,
      content: content ?? undefined
    }
  });

  sendSuccess(res, updated, { message: 'Lesson plan updated successfully' });
};

/**
 * POST /v1/copilot/workflow
 * Initiates a multi-step automation workflow.
 */
export const executeWorkflow = async (req: Request, res: Response): Promise<void> => {
  const { workflowName, tasks } = req.body;
  const userId = getRequestUserId(req);
  const organizationId = getRequestOrgId(req) ?? '';

  if (!workflowName || !Array.isArray(tasks) || tasks.length === 0) {
    sendError(res, 400, 'workflowName and tasks[] are required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }
  if (!withinBounds(MAX_FIELD, workflowName) || tasks.length > 50 || JSON.stringify(tasks).length > 20000) {
    sendError(res, 400, 'Input too long', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const workflow = await TeacherCopilotService.executeWorkflow(
    userId,
    organizationId,
    workflowName,
    tasks
  );

  sendSuccess(res, workflow, { message: 'Workflow queued' }, 201);
};

/**
 * GET /v1/copilot/workflows
 * Lists automation workflows for the authenticated user.
 */
export const listWorkflows = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);
  const organizationId = getRequestOrgId(req) ?? '';

  const workflows = await prisma.copilotWorkflow.findMany({
    where: { userId, organizationId: organizationId || undefined },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  sendSuccess(res, workflows, { message: 'Workflows retrieved' });
};

/**
 * POST /v1/copilot/obe-analysis
 * Generates an automated accreditation report (e.g., NBA, NAAC) using Hybrid RAG and calculated attainment.
 */
export const analyzeOBE = async (req: Request, res: Response): Promise<void> => {
  const { reportType, courseId, threshold } = req.body ?? {};

  if (typeof reportType !== 'string' || !reportType.trim() || typeof courseId !== 'string' || !courseId) {
    sendError(res, 400, 'reportType and courseId are required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }
  const limit = threshold === undefined ? 0.6 : Number(threshold);
  if (!Number.isFinite(limit) || limit <= 0 || limit > 1) {
    sendError(res, 400, 'threshold must be between 0 and 1', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const report = await buildAccreditationReport(
    requireRequestOrgId(req),
    courseId,
    reportType.trim().slice(0, 40),
    limit,
  );
  sendSuccess(res, { report: report.markdown, details: report }, { message: 'OBE Analysis Complete' });
};

/**
 * POST /v1/copilot/test-paper
 * Generates an end-to-end examination paper with answer key and marking scheme.
 */
export const generateTestPaper = async (req: Request, res: Response): Promise<void> => {
  const { subject, topic, grade, duration, totalMarks, difficulty, customInstructions } = req.body;
  const userId = getRequestUserId(req);
  const organizationId = getRequestOrgId(req) ?? '';

  if (!subject || !topic) {
    sendError(res, 400, 'subject and topic are required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }
  if (
    !withinBounds(MAX_FIELD, subject, topic, grade, duration, totalMarks, difficulty) ||
    !withinBounds(MAX_INSTRUCTIONS, customInstructions)
  ) {
    sendError(res, 400, 'Input too long', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const paper = await TeacherCopilotService.generateTestPaper(userId, organizationId, {
    subject,
    topic,
    grade,
    duration,
    totalMarks,
    difficulty,
    customInstructions
  });

  sendSuccess(res, paper, { message: 'Examination test paper generated successfully' }, 201);
};

/**
 * GET /v1/copilot/test-papers
 * Retrieves all generated test papers.
 */
export const getTestPapers = async (req: Request, res: Response): Promise<void> => {
  const where = generatedPaperScope(req);

  const papers = await prisma.generatedPaper.findMany({
    where,
    include: {
      assignment: {
        select: {
          id: true,
          title: true,
          subject: true,
          duration: true,
          totalMarks: true,
          status: true,
          createdById: true
        }
      }
    },
    orderBy: { createdAt: 'desc' },
    take: 50
  });

  sendSuccess(res, papers, { message: 'Test papers retrieved' });
};

/**
 * GET /v1/copilot/test-paper/:id
 * Retrieves a single test paper with full section and question details.
 */
export const getTestPaperById = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;

  const paper = await prisma.generatedPaper.findFirst({
    where: { id, ...generatedPaperScope(req) },
    include: {
      assignment: true
    }
  });

  if (!paper) {
    sendError(res, 404, 'Test paper not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  sendSuccess(res, paper, { message: 'Test paper retrieved' });
};

/**
 * DELETE /v1/copilot/test-paper/:id
 * Deletes a test paper.
 */
export const deleteTestPaper = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;

  const paper = await prisma.generatedPaper.findFirst({ where: { id, ...generatedPaperScope(req) } });
  if (!paper) {
    sendError(res, 404, 'Test paper not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  await prisma.generatedPaper.delete({ where: { id } });
  if (paper.assignmentId) {
    try {
      await prisma.assignment.delete({ where: { id: paper.assignmentId } });
    } catch {
      // ignore if cascade already deleted
    }
  }

  sendSuccess(res, { deleted: true }, { message: 'Test paper deleted' });
};

