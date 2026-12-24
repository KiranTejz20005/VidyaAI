import { AppError } from '../api/common/errors';
import type { Socket } from 'socket.io';
import { AITutorService } from '../services/ai-tutor.service';
import { StreakService } from '../services/streak.service';
import prisma from '../config/prisma';
import { logger } from '../utils/logger';
import type { ClientToServerEvents, ServerToClientEvents, SocketData } from '../types/socket.types';
import { isBoundedText, isValidRequestId, SOCKET_LIMITS, TokenBucket } from './socket-guards';

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Mode names are short identifiers (standard / hint / socratic); anything else is rejected. */
const TUTOR_MODE_RE = /^[A-Za-z_]{1,20}$/;
const activeStreams = new Map<string, AbortController>();
/** Concurrent LLM streams per user, across all of that user's sockets. */
const streamsPerUser = new Map<string, number>();

type TutorSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

/** Identity verified by the handshake middleware; never taken from an event payload. */
function socketUserId(socket: TutorSocket): string | undefined {
  return socket.data.user?.id;
}

function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID_RE.test(value.trim());
}

function sessionRoom(sessionId: string): string {
  return `tutor:${sessionId.trim()}`;
}

async function verifySessionAccess(sessionId: string, userId: string): Promise<boolean> {
  const session = await prisma.tutorSession.findUnique({
    where: { id: sessionId },
    select: { studentId: true, status: true },
  });
  return Boolean(session && session.studentId === userId && session.status === 'ACTIVE');
}

export function registerTutorSocketHandlers(socket: TutorSocket): void {
  // Per-socket budget for tutor events (separate from the general chat budget).
  const budget = new TokenBucket(SOCKET_LIMITS.eventBurst, SOCKET_LIMITS.eventRefillPerSecond);

  socket.on('tutor:join_session', async ({ sessionId } = {} as { sessionId: string }) => {
    if (!budget.tryRemove()) return;
    if (!isValidSessionId(sessionId)) return;
    const userId = socketUserId(socket);
    if (!userId) return;

    const allowed = await verifySessionAccess(sessionId, userId);
    if (!allowed) {
      socket.emit('tutor:error', { requestId: 'join', error: 'Not authorized for this tutor session' });
      return;
    }

    socket.join(sessionRoom(sessionId));
  });

  socket.on('tutor:leave_session', ({ sessionId } = {} as { sessionId: string }) => {
    if (!isValidSessionId(sessionId)) return;
    socket.leave(sessionRoom(sessionId));
  });

  socket.on('tutor:stream_query', async (payload) => {
    const { sessionId, message, mode, requestId } = payload ?? ({} as typeof payload);
    const userId = socketUserId(socket);
    const safeRequestId = isValidRequestId(requestId) ? requestId : 'unknown';

    if (!budget.tryRemove()) {
      socket.emit('tutor:error', { requestId: safeRequestId, error: 'Too many requests, slow down' });
      return;
    }

    if (
      !userId ||
      !isValidSessionId(sessionId) ||
      !isValidRequestId(requestId) ||
      !isBoundedText(message, SOCKET_LIMITS.maxMessageLength) ||
      (mode !== undefined && (typeof mode !== 'string' || !TUTOR_MODE_RE.test(mode)))
    ) {
      socket.emit('tutor:error', {
        requestId: safeRequestId,
        error: 'Invalid tutor stream request',
      });
      return;
    }

    const allowed = await verifySessionAccess(sessionId, userId);
    if (!allowed) {
      socket.emit('tutor:error', { requestId, error: 'Not authorized for this tutor session' });
      return;
    }

    const streamKey = `${socket.id}:${requestId}`;
    const replacing = activeStreams.get(streamKey);
    if (!replacing && (streamsPerUser.get(userId) ?? 0) >= SOCKET_LIMITS.maxConcurrentTutorStreamsPerUser) {
      socket.emit('tutor:error', { requestId, error: 'Too many tutor responses in progress' });
      return;
    }
    replacing?.abort();
    const abortController = new AbortController();
    activeStreams.set(streamKey, abortController);
    streamsPerUser.set(userId, (streamsPerUser.get(userId) ?? 0) + 1);

    socket.join(sessionRoom(sessionId));

    let chunkIndex = 0;
    try {
      const session = await prisma.tutorSession.findUnique({
        where: { id: sessionId },
        select: { organizationId: true },
      });
      const organizationId = session?.organizationId ?? '';

      for await (const event of AITutorService.streamChat(
        sessionId,
        userId,
        organizationId,
        message.trim(),
        mode,
        abortController.signal
      )) {
        if (abortController.signal.aborted) break;

        if (event.type === 'sources') {
          socket.emit('tutor:sources', { requestId, sources: event.sources });
        } else if (event.type === 'token') {
          socket.emit('tutor:chunk', { requestId, token: event.token, index: chunkIndex++ });
        } else if (event.type === 'done') {
          await StreakService.recordActivity(userId);
          socket.emit('tutor:done', {
            requestId,
            messageId: event.result.messageId,
            message: event.result.message,
            followUp: event.result.followUp,
            confidence: event.result.confidenceScore,
            ragReferences: event.result.ragReferences,
          });
        }
      }
    } catch (error) {
      logger.error({ err: error, sessionId, requestId }, 'Tutor stream failed');
      // Internal error details (provider/DB messages) are logged, never sent to the client.
      socket.emit('tutor:error', {
        requestId,
        error: error instanceof AppError ? error.message : 'Tutor stream failed',
      });
    } finally {
      if (activeStreams.get(streamKey) === abortController) activeStreams.delete(streamKey);
      const remaining = (streamsPerUser.get(userId) ?? 1) - 1;
      if (remaining > 0) streamsPerUser.set(userId, remaining);
      else streamsPerUser.delete(userId);
    }
  });

  socket.on('disconnect', () => {
    for (const [key, controller] of activeStreams.entries()) {
      if (key.startsWith(`${socket.id}:`)) {
        controller.abort();
        activeStreams.delete(key);
      }
    }
  });
}

export function abortTutorStreamsForSocket(socketId: string): void {
  for (const [key, controller] of activeStreams.entries()) {
    if (key.startsWith(`${socketId}:`)) {
      controller.abort();
      activeStreams.delete(key);
    }
  }
}
