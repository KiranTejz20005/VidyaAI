import type { Request, Response } from 'express';
import path from 'path';
import { ApiError } from '../common/errors';
import { AccessDeniedError, NotFoundError, loadSubmissionScoped } from '../../security/assignment-access';
import {
  SubmissionFileUnavailableError,
  readSubmissionFile,
  submissionFileName,
} from '../../services/submission-file.service';
import { extractEmbeddedImagesFromPdfBuffer } from '../../services/document-extractor.service';

/** Types a browser can show safely in place. Everything else (HTML, SVG, ...) is only ever downloaded. */
const INLINE_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/**
 * GET /grading/submissions/:submissionId/file?page=N
 * Streams an answer sheet to staff who may grade it. For a scanned PDF, `page` returns that page's
 * image, matching the page numbers the answer regions refer to.
 */
export const getSubmissionFile = async (req: Request, res: Response): Promise<void> => {
  try {
    const submission = await loadSubmissionScoped(req, req.params.submissionId);
    let data = await readSubmissionFile(submission.fileUrl);
    const name = submissionFileName(submission.fileUrl);
    let type = INLINE_TYPES[path.extname(name).toLowerCase()];

    const page = Number(req.query.page);
    if (type === 'application/pdf' && Number.isInteger(page) && page > 0) {
      const image = extractEmbeddedImagesFromPdfBuffer(data)[page - 1];
      if (image) {
        data = image.buffer;
        type = image.mimeType || 'image/jpeg';
      }
    }

    res.setHeader('Content-Type', type ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `${type ? 'inline' : 'attachment'}; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(data);
  } catch (err) {
    if (err instanceof AccessDeniedError) throw ApiError.forbidden(err.message);
    if (err instanceof NotFoundError || err instanceof SubmissionFileUnavailableError) throw ApiError.notFound(err.message);
    throw err;
  }
};
