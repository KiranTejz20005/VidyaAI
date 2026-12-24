import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, Buffer>());
vi.mock('../../services/storage', () => ({
  getStorageAdapter: () => ({
    save: async (key: string, data: Buffer) => void store.set(key, data),
    get: async (key: string) => store.get(key) ?? null,
    delete: async (key: string) => void store.delete(key),
  }),
}));

import {
  SubmissionFileUnavailableError,
  deleteSubmissionFile,
  readSubmissionFile,
  saveUploadedSubmission,
  submissionFileName,
} from '../../services/submission-file.service';
import { extractTextFromFile } from '../../services/grader.service';

const tmp = path.join(os.tmpdir(), `vidya-sub-${process.pid}.txt`);
afterAll(() => fs.rm(tmp, { force: true }));
beforeEach(() => store.clear());

const owner = { assignmentId: 'a1', studentId: 'stu' };

describe('submission files', () => {
  it('go to shared storage and leave nothing on the web server', async () => {
    await fs.writeFile(tmp, 'photosynthesis');
    const url = await saveUploadedSubmission({ path: tmp, originalname: 'My Answers.TXT', mimetype: 'text/plain' }, owner);
    expect(url).toMatch(/^storage:students\/a1\/stu\/.+-my-answers\.txt$/);
    expect((await readSubmissionFile(url)).toString()).toBe('photosynthesis');
    expect(await extractTextFromFile(url, 'TXT')).toBe('photosynthesis');
    expect(submissionFileName(url)).toMatch(/my-answers\.txt$/);
    await expect(fs.access(tmp)).rejects.toBeTruthy();
    await deleteSubmissionFile(url);
    expect(store.size).toBe(0);
  });

  it('fail loudly when missing, so a lost file is never graded as a blank answer', async () => {
    for (const url of ['storage:students/a1/gone.pdf', '/uploads/gone.pdf', '', '/etc/passwd', '../../.env']) {
      await expect(readSubmissionFile(url)).rejects.toBeInstanceOf(SubmissionFileUnavailableError);
    }
    await expect(extractTextFromFile('storage:students/a1/gone.pdf', 'PDF')).rejects.toBeInstanceOf(SubmissionFileUnavailableError);
  });
});
