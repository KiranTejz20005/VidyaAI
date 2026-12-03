import { Request, Response } from 'express';
import { AITutorService } from '../services/ai-tutor.service';
import { sendSuccess, sendError } from '../utils/api-response.util';
import { getRequestOrgId, getRequestUserId } from '../security/request-context';
import prisma from '../config/prisma';
import { StreakService } from '../services/streak.service';

const MAX_SUBJECT = 200;
const MAX_TITLE = 200;
const MAX_MESSAGE = 4000;
const MODE_RE = /^[A-Za-z_]{1,20}$/;

/**
 * POST /v1/tutor/sessions
 * Creates a new AI Tutor session for the authenticated student.
 */
export const createSession = async (req: Request, res: Response): Promise<void> => {
  const { subject, tutorMode } = req.body;
  const studentId = getRequestUserId(req);
  const organizationId = getRequestOrgId(req) ?? '';

  if (!studentId || !subject) {
    sendError(res, 400, 'studentId and subject are required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }
  // `subject` and `tutorMode` are interpolated into every tutor prompt of this session.
  if (
    typeof subject !== 'string' ||
    subject.length > MAX_SUBJECT ||
    (tutorMode !== undefined && (typeof tutorMode !== 'string' || !MODE_RE.test(tutorMode)))
  ) {
    sendError(res, 400, 'Invalid subject or tutorMode', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const session = await prisma.tutorSession.create({
    data: {
      studentId,
      organizationId: organizationId || null,
      subject,
      title: 'New Chat',
      tutorMode: tutorMode ?? 'SOCRATIC',
      status: 'ACTIVE',
    },
  });

  sendSuccess(res, session, { message: 'Tutor session created' }, 201);
};

/**
 * GET /v1/tutor/sessions
 * Lists all tutor sessions for a given studentId.
 */
export const listSessions = async (req: Request, res: Response): Promise<void> => {
  const studentId = getRequestUserId(req);

  if (!studentId) {
    sendError(res, 400, 'User ID is missing', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const sessions = await prisma.tutorSession.findMany({
    where: { studentId },
    orderBy: { updatedAt: 'desc' },
  });

  sendSuccess(res, sessions, { message: 'Sessions retrieved' });
};

/**
 * GET /v1/tutor/sessions/:sessionId
 * Returns a session with its messages.
 */
export const getSession = async (req: Request, res: Response): Promise<void> => {
  const { sessionId } = req.params;
  const studentId = getRequestUserId(req);

  const session = await prisma.tutorSession.findFirst({
    where: { id: sessionId, studentId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });

  if (!session) {
    sendError(res, 404, 'Session not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  sendSuccess(res, session, { message: 'Session retrieved' });
};

/**
 * POST /v1/tutor/sessions/:sessionId/chat
 * Sends a student message and returns an AI tutor reply.
 */
export const chat = async (req: Request, res: Response): Promise<void> => {
  const { sessionId } = req.params;
  const { message, mode } = req.body;
  const studentId = getRequestUserId(req);

  if (!studentId || !message) {
    sendError(res, 400, 'studentId and message are required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }
  if (
    typeof message !== 'string' ||
    message.length > MAX_MESSAGE ||
    (mode !== undefined && (typeof mode !== 'string' || !MODE_RE.test(mode)))
  ) {
    sendError(res, 400, 'Invalid message or mode', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  // RAG retrieval is scoped to the session's own tenant (same as the socket path), never
  // to an organization id the caller could vary.
  const owned = await prisma.tutorSession.findFirst({
    where: { id: sessionId, studentId },
    select: { organizationId: true },
  });
  if (!owned) {
    sendError(res, 404, 'Session not found', { errorCode: 'NOT_FOUND' });
    return;
  }
  const organizationId = owned.organizationId ?? '';

  const reply = await AITutorService.chat(sessionId, studentId, organizationId, message, mode);

  // Update streak!
  await StreakService.recordActivity(studentId);

  // If this was the first user message and title is "New Chat", we should really generate one...
  // but for now, we just rely on rename APIs.
  // We'll update the updatedAt timestamp on the session
  await prisma.tutorSession.update({
    where: { id: sessionId },
    data: { updatedAt: new Date() },
  });

  sendSuccess(res, reply, { message: 'Tutor replied' });
};

/**
 * PATCH /v1/tutor/sessions/:sessionId/close
 * Closes an active tutor session.
 */
export const closeSession = async (req: Request, res: Response): Promise<void> => {
  const { sessionId } = req.params;
  const studentId = getRequestUserId(req);

  const owned = await prisma.tutorSession.findFirst({ where: { id: sessionId, studentId }, select: { id: true } });
  if (!owned) {
    sendError(res, 404, 'Session not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  const updated = await prisma.tutorSession.update({
    where: { id: sessionId },
    data: { status: 'CLOSED' },
  });

  sendSuccess(res, updated, { message: 'Session closed' });
};

/**
 * PATCH /v1/tutor/sessions/:sessionId/title
 * Renames a tutor session.
 */
export const renameSession = async (req: Request, res: Response): Promise<void> => {
  const { sessionId } = req.params;
  const { title } = req.body;
  const studentId = getRequestUserId(req);

  if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > MAX_TITLE) {
    sendError(res, 400, 'Title is required', { errorCode: 'VALIDATION_ERROR' });
    return;
  }

  const session = await prisma.tutorSession.findUnique({ where: { id: sessionId } });
  if (!session || session.studentId !== studentId) {
    sendError(res, 404, 'Session not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  const updated = await prisma.tutorSession.update({
    where: { id: sessionId },
    data: { title: title.trim() },
  });

  sendSuccess(res, updated, { message: 'Session renamed' });
};

/**
 * DELETE /v1/tutor/sessions/:sessionId
 * Deletes a tutor session and its messages.
 */
export const deleteSession = async (req: Request, res: Response): Promise<void> => {
  const { sessionId } = req.params;
  const studentId = getRequestUserId(req);

  const session = await prisma.tutorSession.findUnique({ where: { id: sessionId } });
  if (!session || session.studentId !== studentId) {
    sendError(res, 404, 'Session not found', { errorCode: 'NOT_FOUND' });
    return;
  }

  await prisma.tutorSession.delete({
    where: { id: sessionId },
  });

  sendSuccess(res, null, { message: 'Session deleted' });
};
