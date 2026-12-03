import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';
import { AppError } from '../api/common/errors';
import { logger as baseLogger } from '../utils/logger';

/**
 * A file rejected by the upload filter. Its message is curated, user-facing
 * copy, so it is returned as a 400 even in production.
 */
export class UploadRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadRejectedError';
  }
}

function getRequestLogger(req: Request) {
  const reqLogger = (req as any).logger;
  return reqLogger ?? baseLogger;
}

function getRequestId(req: Request): string | undefined {
  return (req as any).requestId ?? (req.headers['x-request-id'] as string | undefined);
}

export function errorMiddleware(
  error: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const log = getRequestLogger(req);
  const requestId = getRequestId(req);
  const isProduction = process.env.NODE_ENV === 'production';

  // Operational AppError: safe to expose code/status/message (known, curated copy).
  if (error instanceof AppError) {
    if (!error.isOperational) {
      log.error({ err: error, stack: error.stack }, 'Non-operational application error');
    }
    res.status(error.statusCode).json({
      success: false,
      error: error.isOperational ? error.message : (isProduction ? 'Internal server error' : error.message),
      code: error.code,
      requestId,
    });
    return;
  }

  // Handle Zod Schema validation errors
  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: error.flatten().fieldErrors,
      requestId,
    });
    return;
  }

  // Handle Multer upload-specific errors
  if (error instanceof multer.MulterError) {
    res.status(400).json({
      success: false,
      error: `File upload failed: ${error.message}`,
      details: error.field ? { [error.field]: [error.message] } : undefined,
      requestId,
    });
    return;
  }

  // Handle request body too large (PayloadTooLargeError)
  if ((error as any).type === 'entity.too.large') {
    res.status(413).json({ success: false, error: 'Request body too large', requestId });
    return;
  }

  // Upload filter rejections carry curated, user-facing copy. Matched by type
  // (not by message substring) so arbitrary internal errors never leak.
  if (error instanceof UploadRejectedError) {
    res.status(400).json({
      success: false,
      error: error.message,
      requestId,
    });
    return;
  }

  // Malformed JSON body (body-parser): a client error, not a 500.
  if ((error as any).type === 'entity.parse.failed') {
    res.status(400).json({ success: false, error: 'Malformed request body', requestId });
    return;
  }

  // Unknown error: never leak raw message or stack in production.
  log.error({ err: error, stack: error.stack }, 'Unhandled error');
  res.status(500).json({
    success: false,
    error: isProduction ? 'Internal server error' : error.message,
    code: 'INTERNAL_ERROR',
    requestId,
  });
}
