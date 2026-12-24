'use client';

import { useEffect, useState } from 'react';
import { fetchSubmissionFile } from '@/services/grading.service';

export type SubmissionFileKind = 'image' | 'pdf' | 'other';

interface SubmissionFile {
  url: string | null;
  kind: SubmissionFileKind;
  loading: boolean;
  error: string | null;
}

const IDLE: SubmissionFile = { url: null, kind: 'other', loading: false, error: null };

const kindOf = (type: string): SubmissionFileKind =>
  type.startsWith('image/') ? 'image' : type.startsWith('application/pdf') ? 'pdf' : 'other';

/**
 * Loads an answer sheet (or one page of a scanned PDF) through the authenticated API. The object
 * URL is released when the page changes or the viewer closes. Pass null to load nothing.
 */
export function useSubmissionFile(submissionId: string | null, page?: number): SubmissionFile & { retry: () => void } {
  const [file, setFile] = useState<SubmissionFile>(IDLE);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!submissionId) {
      setFile(IDLE);
      return;
    }
    const controller = new AbortController();
    let url: string | null = null;
    setFile({ ...IDLE, loading: true });
    fetchSubmissionFile(submissionId, page, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setFile({ url, kind: kindOf(blob.type), loading: false, error: null });
      })
      .catch((err: { response?: { status?: number } }) => {
        if (controller.signal.aborted) return;
        setFile({
          ...IDLE,
          error:
            err?.response?.status === 404
              ? 'The submitted file is no longer available.'
              : 'The answer sheet could not be loaded.',
        });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [submissionId, page, attempt]);

  return { ...file, retry: () => setAttempt((n) => n + 1) };
}
