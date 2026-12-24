import { lessonForStudent } from '../utils/student-lesson';
import { Request, Response } from 'express';
import fs from 'fs/promises';
import prisma from '../config/prisma';
import { logger } from '../utils/logger';
import { requireRequestOrgId, getRequestUserId } from '../security/request-context';
import {
  loadAssignmentForRequest,
  assertStudentCanViewAssignment,
  getStudentEmail,
  handleAccessError,
  studentVisibleAssignmentWhere,
} from '../security/assignment-access';
import {
  AttemptError,
  DRAFT_FILE_TYPE,
  EDITABLE_ATTEMPT_STATUSES,
  assertCanSubmit,
  findAttempt,
  isPastDeadline,
  saveAttemptDraft,
  startAttempt,
  submissionDeadline,
  submitAttempt,
  type AttemptOwner,
} from '../services/student-attempt.service';
import { attendanceRate } from '../services/attendance.service';
import { StreakService } from '../services/streak.service';
import {
  deleteSubmissionFile,
  saveSubmissionFile,
  saveUploadedSubmission,
} from '../services/submission-file.service';

/** Marks and feedback stay private until the teacher publishes the result. */
const isResultReleased = (status: string) => status === 'RESULT_PUBLISHED';

function handleAttemptError(res: Response, err: unknown): boolean {
  if (err instanceof AttemptError) {
    res.status(409).json({ success: false, code: err.code, error: err.message });
    return true;
  }
  return handleAccessError(res, err);
}

function getOrgId(req: Request): string {
  return requireRequestOrgId(req);
}

function getUserId(req: Request): string {
  return getRequestUserId(req);
}

/**
 * Rank of a student inside their organization by average published score.
 * `current` is 0 (unranked) until the student has at least one published result.
 */
async function computeOrgRank(orgId: string, userId: string): Promise<{ current: number; total: number }> {
  const graded = await prisma.studentSubmission.findMany({
    where: { organizationId: orgId, status: 'RESULT_PUBLISHED' },
    select: { studentId: true, evaluations: { select: { score: true, totalMarks: true } } },
  });
  const sums = new Map<string, { score: number; max: number }>();
  for (const sub of graded) {
    for (const ev of sub.evaluations) {
      if (!ev.totalMarks || ev.totalMarks <= 0) continue;
      const acc = sums.get(sub.studentId) ?? { score: 0, max: 0 };
      acc.score += ev.score ?? 0;
      acc.max += ev.totalMarks;
      sums.set(sub.studentId, acc);
    }
  }
  const averages = [...sums.entries()].map(([id, a]) => [id, a.score / a.max] as const);
  const mine = sums.get(userId);
  if (!mine) return { current: 0, total: averages.length };
  const myAvg = mine.score / mine.max;
  const better = averages.filter(([, avg]) => avg > myAvg).length;
  return { current: better + 1, total: averages.length };
}

async function getPublishedAssignmentsForStudent(req: Request) {
  const orgId = getOrgId(req);
  const userId = getUserId(req);

  const assessments = await prisma.assignment.findMany({
    where: studentVisibleAssignmentWhere({ id: userId, email: await getStudentEmail(req, userId), organizationId: orgId }),
    include: { createdBy: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: 'desc' },
  });

  const submissions = await prisma.studentSubmission.findMany({
    where: { studentId: userId, organizationId: orgId },
    select: { 
      assignmentId: true, 
      status: true, 
      submittedAt: true,
      evaluations: { select: { score: true, totalMarks: true } }
    },
    orderBy: { submittedAt: 'desc' },
  });

  return { assessments, submissions };
}

export const getDashboard = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = getUserId(req);
    const orgId = getOrgId(req);

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true } });

    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: userId },
      include: {
        section: {
          include: { classroom: { select: { name: true } } },
        },
      },
    });

    const { assessments, submissions } = await getPublishedAssignmentsForStudent(req);

    const pendingSubmissions = submissions.filter((s) => ['SUBMITTED', 'UNDER_REVIEW', 'GRADED'].includes(s.status));
    const completedSubmissions = submissions.filter((s) => isResultReleased(s.status));

    const now = new Date();
    const upcomingAssignments = assessments
      .filter((a) => !isPastDeadline(a.dueDate, now))
      .filter((a) => {
        const sub = submissions.find((s) => s.assignmentId === a.id);
        return !sub || EDITABLE_ATTEMPT_STATUSES.includes(sub.status);
      })
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

    const nextTest = upcomingAssignments.length > 0 ? {
      title: upcomingAssignments[0].title,
      daysLeft: Math.ceil((new Date(upcomingAssignments[0].dueDate).getTime() - now.getTime()) / (1000 * 3600 * 24))
    } : null;

    const upcomingTests = upcomingAssignments.slice(0, 3).map((a) => {
      const parts = new Date(a.dueDate).toDateString().split(' ');
      return {
        id: a.id,
        dateStr: `${parts[1].toUpperCase()}\n${parts[2]}`,
        title: a.title,
        time: new Date(a.dueDate).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
      };
    });

    const activeAssignments = assessments
      .filter((a) => {
        if (isPastDeadline(a.dueDate, now)) return false;
        const sub = submissions.find((s) => s.assignmentId === a.id);
        return !sub || EDITABLE_ATTEMPT_STATUSES.includes(sub.status);
      })
      .slice(0, 4)
      .map(a => {
        const daysToDue = Math.ceil((new Date(a.dueDate).getTime() - now.getTime()) / (1000 * 3600 * 24));
        const sub = submissions.find((s) => s.assignmentId === a.id);
        return {
          id: a.id,
          title: a.title,
          subject: a.subject,
          chapter: 'General',
          teacher: a.createdBy ? `${a.createdBy.firstName} ${a.createdBy.lastName}` : 'Instructor',
          progress: sub && sub.status === 'IN_PROGRESS' ? 50 : (sub && sub.status === 'STARTED' ? 10 : 0),
          dueDateStatus: daysToDue <= 0 ? 'DUE TODAY' : `IN ${daysToDue} DAYS`
        };
      });

    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const startOfLastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const attendanceRecords = await prisma.attendanceRecord.findMany({
      where: { studentId: userId, organizationId: orgId, date: { gte: startOfLastMonth } },
      select: { status: true, date: true },
    });
    const thisMonth = attendanceRecords.filter((r) => r.date >= startOfMonth);
    const lastMonth = attendanceRecords.filter((r) => r.date < startOfMonth);
    const monthlyAttendance = attendanceRate(thisMonth);
    const attendanceChange = thisMonth.length && lastMonth.length ? monthlyAttendance - attendanceRate(lastMonth) : null;
    const attendanceTrend =
      attendanceChange === null ? '' : attendanceChange > 1 ? 'Improving' : attendanceChange < -1 ? 'Declining' : 'Stable';

    const globalRank = await computeOrgRank(orgId, userId);

    const currentStreak = await StreakService.getCurrentStreak(userId);
    const weeklyGoalProgress = Math.min(100, Math.round((currentStreak / 7) * 100));

    const assessmentById = new Map(assessments.map((a) => [a.id, a]));
    const recentResults = completedSubmissions.flatMap((s) => {
      const evaluation = s.evaluations[0];
      if (!evaluation || evaluation.totalMarks <= 0) return [];
      const assessment = assessmentById.get(s.assignmentId);
      return [{
        assignmentId: s.assignmentId,
        title: assessment?.title || 'Assignment',
        subject: assessment?.subject || 'General',
        score: evaluation.score,
        totalMarks: evaluation.totalMarks,
        percentage: (evaluation.score / evaluation.totalMarks) * 100,
        submittedAt: s.submittedAt,
      }];
    }).slice(0, 5);

    let aiInsight = null;
    if (recentResults.length > 0) {
      // Find the weakest recent result
      const weakest = recentResults.reduce((prev, curr) => (prev.percentage < curr.percentage ? prev : curr));
      if (weakest.percentage < 80) {
        aiInsight = {
          performanceArea: 'quiz',
          recommendedTopic: weakest.subject || weakest.title,
          testDay: nextTest ? nextTest.title : 'upcoming',
        };
      }
    }
    
    if (!aiInsight && nextTest) {
      // If no weak results but there's a next test, recommend prepping for it
      aiInsight = {
        performanceArea: 'course',
        recommendedTopic: nextTest.title,
        testDay: 'upcoming',
      };
    }
    
    // Default fallback if no data
    if (!aiInsight) {
      aiInsight = {
        performanceArea: 'general',
        recommendedTopic: 'core foundations',
        testDay: 'next',
      };
    }

    res.json({
      success: true,
      data: {
        user: { firstName: user?.firstName || 'Student' },
        weeklyGoalProgress,
        nextTest,
        monthlyAttendance,
        attendanceTrend,
        attendanceRecorded: thisMonth.length > 0,
        globalRank,
        activeAssignments,
        upcomingTests,
        aiInsight,
        currentStreak,
        enrolledClasses: enrollments.map((e) => ({
          sectionId: e.sectionId,
          sectionName: e.section.name,
          className: e.section.classroom?.name || '',
        })),
        availableAssessments: assessments.length,
        pendingSubmissions: pendingSubmissions.length,
        completedItems: completedSubmissions.length,
        recentResults,
      },
    });
  } catch (error: any) {
    logger.error(`[Student:getDashboard] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to load dashboard' });
  }
};

export const getStats = async (req: Request, res: Response): Promise<void> => {
  try {
    const { assessments, submissions } = await getPublishedAssignmentsForStudent(req);
    const completed = submissions.filter((s) => isResultReleased(s.status)).length;
    const pending = submissions.filter((s) => ['SUBMITTED', 'UNDER_REVIEW', 'GRADED'].includes(s.status)).length;

    res.json({
      success: true,
      data: {
        totalAssessments: assessments.length,
        completed,
        pending,
        available: assessments.length - completed,
      },
    });
  } catch (error: any) {
    logger.error(`[Student:getStats] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to load stats' });
  }
};

export const getMyLessons = async (req: Request, res: Response): Promise<void> => {
  try {
    const orgId = getOrgId(req);

    const lessons = await prisma.lessonPlan.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: lessons.map(lessonForStudent) });
  } catch (error: any) {
    logger.error(`[Student:getMyLessons] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch lessons' });
  }
};

export const getLessonDetail = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const orgId = getOrgId(req);

    const plan = await prisma.lessonPlan.findFirst({ where: { id, organizationId: orgId } });
    let lesson: any = plan ? lessonForStudent(plan) : null;
    if (lesson) {
      let parsedObjectives = lesson.objectives;
      if (typeof parsedObjectives === 'string') {
        try {
          const parsed = JSON.parse(parsedObjectives);
          parsedObjectives = Array.isArray(parsed) ? parsed : parsedObjectives.split('\n').filter(Boolean);
        } catch {
          parsedObjectives = parsedObjectives.split('\n').filter(Boolean);
        }
      }
      let parsedSections = lesson.sections;
      if (typeof parsedSections === 'string') {
        try {
          parsedSections = JSON.parse(parsedSections);
        } catch {
          parsedSections = [];
        }
      }
      lesson = {
        ...lesson,
        objectives: Array.isArray(parsedObjectives) ? parsedObjectives : [],
        sections: Array.isArray(parsedSections) ? parsedSections : [],
      };
    }

    if (!lesson) {
      res.status(404).json({ success: false, error: 'Lesson not found' });
      return;
    }

    res.json({ success: true, data: lesson });
  } catch (error: any) {
    logger.error(`[Student:getLessonDetail] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch lesson detail' });
  }
};

export const getMyAssessments = async (req: Request, res: Response): Promise<void> => {
  try {
    const { assessments, submissions } = await getPublishedAssignmentsForStudent(req);

    const data = assessments.map((a) => {
      const sub = submissions.find((s) => s.assignmentId === a.id);
      const attemptStatus = sub ? sub.status : 'AVAILABLE';
      const isPastDue = isPastDeadline(a.dueDate);
      
      let dashboardCategory = 'UPCOMING';
      if (['SUBMITTED', 'GRADED', 'RESULT_PUBLISHED', 'UNDER_REVIEW'].includes(attemptStatus)) {
        dashboardCategory = 'COMPLETED';
      } else if (['STARTED', 'IN_PROGRESS'].includes(attemptStatus)) {
        dashboardCategory = 'LIVE NOW';
      }
      if (EDITABLE_ATTEMPT_STATUSES.includes(attemptStatus) && isPastDue) dashboardCategory = 'MISSED';

      let score = null;
      let evaluatedMarks = null;
      if (sub && isResultReleased(sub.status) && sub.evaluations.length > 0) {
        score = sub.evaluations[0].score;
        evaluatedMarks = sub.evaluations[0].totalMarks;
      }

      return {
        id: a.id,
        title: a.title,
        description: a.description,
        subject: a.subject,
        dueDate: a.dueDate,
        createdAt: a.createdAt,
        totalMarks: a.totalMarks,
        duration: a.duration,
        attemptStatus,
        dashboardCategory,
        submittedAt: sub?.submittedAt || null,
        score,
        evaluatedMarks,
      };
    });

    res.json({ success: true, data });
  } catch (error: any) {
    logger.error(`[Student:getMyAssessments] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch assessments' });
  }
};

export const getUpcomingAssessments = async (req: Request, res: Response): Promise<void> => {
  try {
    const now = new Date();
    const { assessments, submissions } = await getPublishedAssignmentsForStudent(req);

    const data = assessments
      .filter((a) => !isPastDeadline(a.dueDate, now))
      .filter((a) => {
        const sub = submissions.find((s) => s.assignmentId === a.id);
        return !sub || EDITABLE_ATTEMPT_STATUSES.includes(sub.status);
      })
      .slice(0, 10)
      .map((a) => ({
        id: a.id,
        title: a.title,
        subject: a.subject,
        dueDate: a.dueDate,
        totalMarks: a.totalMarks,
      }));

    res.json({ success: true, data });
  } catch (error: any) {
    logger.error(`[Student:getUpcomingAssessments] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch upcoming assessments' });
  }
};

/** Loads the assessment, checks the student may see it, and identifies their attempt. */
async function loadAttemptOwner(req: Request) {
  const assignment = await loadAssignmentForRequest(req, req.params.id);
  await assertStudentCanViewAssignment(req, assignment);
  const owner: AttemptOwner = { assignment, studentId: getUserId(req), organizationId: getOrgId(req) };
  return { assignment, owner };
}

export const startAssessment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { assignment, owner } = await loadAttemptOwner(req);
    const submission = await startAttempt(owner);

    res.json({
      success: true,
      data: {
        assignment: {
          id: assignment.id,
          title: assignment.title,
          subject: assignment.subject,
          dueDate: assignment.dueDate,
          submissionDeadline: submissionDeadline(assignment.dueDate),
          duration: assignment.duration,
          totalMarks: assignment.totalMarks,
        },
        attemptStatus: submission.status,
        submissionId: submission.id,
      },
    });
  } catch (err) {
    if (handleAttemptError(res, err)) return;
    logger.error(`[Student:startAssessment] ${err}`);
    res.status(500).json({ success: false, error: 'Failed to start assessment' });
  }
};

const DRAFT_MAX_BYTES = 200 * 1024;

/** Server-side answer draft for an online assessment; stored on the student's own (unsubmitted) attempt. */
export const getAssessmentDraft = async (req: Request, res: Response): Promise<void> => {
  try {
    const { owner } = await loadAttemptOwner(req);
    const submission = await findAttempt(owner);

    let answers: Record<string, string> = {};
    if (submission && submission.fileType === DRAFT_FILE_TYPE && EDITABLE_ATTEMPT_STATUSES.includes(submission.status)) {
      try {
        const parsed = JSON.parse(submission.fileUrl);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) answers = parsed;
      } catch {
        // corrupt draft is treated as empty
      }
    }
    res.json({ success: true, data: { answers, updatedAt: submission?.updatedAt ?? null } });
  } catch (err) {
    if (handleAttemptError(res, err)) return;
    logger.error(`[Student:getAssessmentDraft] ${err}`);
    res.status(500).json({ success: false, error: 'Failed to load draft' });
  }
};

export const saveAssessmentDraft = async (req: Request, res: Response): Promise<void> => {
  try {
    const { owner } = await loadAttemptOwner(req);

    const answers = req.body?.answers;
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      res.status(400).json({ success: false, error: 'answers must be an object of question key to answer text' });
      return;
    }
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(answers)) {
      if (typeof value === 'string') clean[key] = value;
    }
    const serialized = JSON.stringify(clean);
    if (Buffer.byteLength(serialized, 'utf8') > DRAFT_MAX_BYTES) {
      res.status(413).json({ success: false, error: 'Draft is too large' });
      return;
    }

    const saved = await saveAttemptDraft(owner, serialized);
    res.json({ success: true, data: { updatedAt: saved.updatedAt } });
  } catch (err) {
    if (handleAttemptError(res, err)) return;
    logger.error(`[Student:saveAssessmentDraft] ${err}`);
    res.status(500).json({ success: false, error: 'Failed to save draft' });
  }
};

function submissionFileType(mimetype: string): string {
  if (mimetype.startsWith('image/')) return mimetype;
  if (mimetype === 'application/pdf') return 'PDF';
  if (mimetype.includes('word') || mimetype.includes('officedocument')) return 'DOCX';
  return 'TXT';
}

/** True when the student typed at least one non-blank answer. */
function hasAnswerText(answers: unknown): boolean {
  if (typeof answers === 'string') return answers.trim().length > 0;
  if (!answers || typeof answers !== 'object') return false;
  return Object.values(answers).some((value) => (typeof value === 'string' ? value.trim().length > 0 : value != null));
}

export const submitAssessment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { assignment, owner } = await loadAttemptOwner(req);
    await assertCanSubmit(owner);

    const [upload] = (req.files as Express.Multer.File[] | undefined) ?? [];
    const answers = req.body.answers || req.body.text || req.body.content || req.body.answersJson;
    const ids = { assignmentId: assignment.id, studentId: owner.studentId };

    let file: { fileUrl: string; fileType: string };
    if (upload) {
      file = { fileType: submissionFileType(upload.mimetype || ''), fileUrl: await saveUploadedSubmission(upload, ids) };
    } else if (hasAnswerText(answers)) {
      const content = typeof answers === 'string' ? answers : JSON.stringify(answers, null, 2);
      file = {
        fileType: 'ONLINE_SUBMISSION',
        fileUrl: await saveSubmissionFile({
          ...ids,
          filename: 'answers.json',
          contentType: 'application/json',
          data: Buffer.from(content, 'utf8'),
        }),
      };
    } else {
      res.status(400).json({ success: false, error: 'Please write your answers or upload a solution file' });
      return;
    }

    try {
      const submission = await submitAttempt(owner, file);
      res.status(201).json({ success: true, data: submission });
    } catch (err) {
      await deleteSubmissionFile(file.fileUrl).catch(() => undefined);
      throw err;
    }
  } catch (err) {
    if (handleAttemptError(res, err)) return;
    logger.error(`[Student:submitAssessment] ${err}`);
    res.status(500).json({ success: false, error: 'Failed to submit assignment' });
  } finally {
    const uploads = (req.files as Express.Multer.File[] | undefined) ?? [];
    await Promise.all(uploads.map((upload) => fs.unlink(upload.path).catch(() => undefined)));
  }
};

export const getMyResults = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = getUserId(req);
    const orgId = getOrgId(req);

    logger.info(`[Student:getMyResults] Fetching results for userId=${userId}, orgId=${orgId}`);
    const submissions = await prisma.studentSubmission.findMany({
      where: {
        studentId: userId,
        organizationId: orgId,
        status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'GRADED', 'RESULT_PUBLISHED'] },
      },
      orderBy: { submittedAt: 'desc' },
      include: { evaluations: true, assignment: { select: { title: true, subject: true, totalMarks: true, organizationId: true } } },
    });

    const data = submissions
      .filter((s) => !s.assignment?.organizationId || s.assignment.organizationId === orgId)
      .map((s) => {
        const released = isResultReleased(s.status);
        const evalObj = released ? s.evaluations[0] ?? null : null;
        const totalMarks = evalObj?.totalMarks || s.assignment?.totalMarks || 0;
        return {
          id: s.id,
          assignmentId: s.assignmentId,
          title: s.assignment?.title || 'Assignment',
          subject: s.assignment?.subject || 'General',
          totalMarks,
          score: evalObj?.score ?? null,
          percentage: evalObj && totalMarks > 0 ? Math.round((evalObj.score / totalMarks) * 100) : null,
          feedback: evalObj?.teacherFeedback || evalObj?.generalFeedback || null,
          status: released ? 'RESULT_PUBLISHED' : 'UNDER_REVIEW',
          submittedAt: s.submittedAt,
          gradedAt: evalObj?.createdAt || null,
        };
      });

    res.json({ success: true, data });
  } catch (error: any) {
    logger.error(`[Student:getMyResults] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch results' });
  }
};

export const getResultDetail = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = getUserId(req);
    const orgId = getOrgId(req);

    const submission = await prisma.studentSubmission.findFirst({
      where: {
        id: req.params.id,
        studentId: userId,
        organizationId: orgId,
        status: 'RESULT_PUBLISHED',
      },
      include: {
        evaluations: true,
        assignment: { select: { title: true, subject: true, totalMarks: true } },
      },
    });

    if (!submission) {
      res.status(404).json({ success: false, error: 'Result not found' });
      return;
    }

    const evalObj = submission.evaluations[0];
    res.json({
      success: true,
      data: {
        id: submission.id,
        assignmentId: submission.assignmentId,
        title: submission.assignment.title,
        subject: submission.assignment.subject,
        totalMarks: evalObj?.totalMarks || submission.assignment.totalMarks,
        score: evalObj?.score ?? null,
        percentage: evalObj && evalObj.totalMarks > 0 ? (evalObj.score / evalObj.totalMarks) * 100 : null,
        feedback: evalObj?.teacherFeedback || evalObj?.generalFeedback || null,
        criteriaGrades: evalObj?.criteriaGrades || null,
        submittedAt: submission.submittedAt,
        gradedAt: evalObj?.createdAt || null,
      },
    });
  } catch (error: any) {
    logger.error(`[Student:getResultDetail] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to fetch result' });
  }
};


export const requestReschedule = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = getUserId(req);
    const orgId = getOrgId(req);
    const { courseId, teacherId, originalDate, preferredDate, preferredTime, reason } = req.body;

    if (!courseId || !originalDate || !preferredDate || !preferredTime || !reason) {
      res.status(400).json({ success: false, error: 'Missing required fields for reschedule request' });
      return;
    }

    if (!(prisma as any).rescheduleRequest) {
      res.status(503).json({ success: false, error: 'Reschedule service is currently unavailable. Database migration pending.' });
      return;
    }

    const rescheduleRequest = await (prisma as any).rescheduleRequest.create({
      data: {
        studentId: userId,
        teacherId,
        courseId,
        organizationId: orgId,
        originalDate: new Date(originalDate),
        preferredDate: new Date(preferredDate),
        preferredTime,
        reason,
        status: 'PENDING',
      },
    });

    res.status(201).json({ success: true, data: rescheduleRequest });
  } catch (error: any) {
    logger.error(`[Student:requestReschedule] ${error}`);
    res.status(500).json({ success: false, error: error.message || 'Failed to submit reschedule request' });
  }
};
