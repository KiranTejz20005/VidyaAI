import fs from 'fs/promises';
import path from 'path';
import { env } from '../config/env';
import { resolveUploadPath } from '../utils/safe-path';
import { getStorageAdapter } from './storage';
import { generateR2ObjectKey, sanitizeFilename } from './storage/key-generator';

/** Marks a `fileUrl` that is an object-storage key rather than a path on one server's disk. */
const STORED_PREFIX = 'storage:';

export class SubmissionFileUnavailableError extends Error {
  constructor(message = 'The submitted file could not be opened. Ask the student to upload it again.') {
    super(message);
    this.name = 'SubmissionFileUnavailableError';
  }
}

export interface SubmissionFileInput {
  assignmentId: string;
  studentId: string;
  filename: string;
  contentType: string;
  data: Buffer;
}

/**
 * Saves a submission through the shared storage adapter, so the grading worker
 * (a separate process, possibly on another machine) can read it.
 */
export async function saveSubmissionFile(input: SubmissionFileInput): Promise<string> {
  const { key } = generateR2ObjectKey({
    scope: 'students',
    entityId: input.assignmentId,
    subFolder: input.studentId,
    filename: input.filename,
  });
  await getStorageAdapter().save(key, input.data, input.contentType);
  return `${STORED_PREFIX}${key}`;
}

/** Moves a file multer wrote to local disk into shared storage and removes the temporary copy. */
export async function saveUploadedSubmission(
  file: Pick<Express.Multer.File, 'path' | 'originalname' | 'mimetype'>,
  owner: { assignmentId: string; studentId: string },
): Promise<string> {
  try {
    const data = await fs.readFile(file.path);
    return await saveSubmissionFile({
      ...owner,
      filename: file.originalname || 'submission',
      contentType: file.mimetype || 'application/octet-stream',
      data,
    });
  } finally {
    await fs.unlink(file.path).catch(() => undefined);
  }
}

/** Saves an uploaded knowledge document where the ingestion worker can read it. */
export async function saveKnowledgeFile(
  file: Pick<Express.Multer.File, 'path' | 'originalname' | 'mimetype'>,
  organizationId: string,
): Promise<string> {
  try {
    const { key } = generateR2ObjectKey({
      scope: 'knowledge',
      entityId: organizationId,
      filename: file.originalname || 'document',
    });
    await getStorageAdapter().save(key, await fs.readFile(file.path), file.mimetype || 'application/octet-stream');
    return `${STORED_PREFIX}${key}`;
  } finally {
    await fs.unlink(file.path).catch(() => undefined);
  }
}

export async function deleteSubmissionFile(fileUrl: string): Promise<void> {
  if (!fileUrl.startsWith(STORED_PREFIX)) return;
  await getStorageAdapter().delete(fileUrl.slice(STORED_PREFIX.length));
}

export function submissionFileName(fileUrl: string): string {
  return sanitizeFilename(fileUrl.replace(/\\/g, '/'));
}

/** Reads a submission from shared storage, or from local disk for rows created before it was used. */
export async function readSubmissionFile(fileUrl: string): Promise<Buffer> {
  if (!fileUrl?.trim()) throw new SubmissionFileUnavailableError('This submission has no file.');

  if (fileUrl.startsWith(STORED_PREFIX)) {
    const data = await getStorageAdapter().get(fileUrl.slice(STORED_PREFIX.length));
    if (!data) throw new SubmissionFileUnavailableError();
    return data;
  }

  const uploadRoot = path.resolve(env.UPLOAD_DIR);
  try {
    return await fs.readFile(resolveUploadPath(fileUrl, uploadRoot));
  } catch {
    throw new SubmissionFileUnavailableError();
  }
}
