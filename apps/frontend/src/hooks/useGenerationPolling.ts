'use client';

import { useEffect, useRef } from 'react';
import { fetchJobStatus } from '@/services/assignment.service';
import { useGenerationStore } from '@/store/generation.store';
import type { GenerationStage } from '@/types/socket.types';

const POLL_MS = 5000;

/**
 * Live events can be missed (a dropped connection, a sleeping laptop), so progress is also read
 * from the server while a paper is being generated. `onCheck` runs after each read.
 */
export function useGenerationPolling(assignmentId: string, active: boolean, onCheck: () => void): void {
  const onCheckRef = useRef(onCheck);
  useEffect(() => {
    onCheckRef.current = onCheck;
  }, [onCheck]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(async () => {
      try {
        const job = await fetchJobStatus(assignmentId);
        if (job?.jobRecordId && job.stage) {
          useGenerationStore
            .getState()
            .setProgress(
              job.jobRecordId,
              job.generationSeq ?? 0,
              job.version ?? 0,
              job.ts ?? Date.now(),
              job.progress,
              job.stage as GenerationStage,
            );
        }
      } catch {
        // A failed check is not a failed generation; the next one may succeed.
      }
      onCheckRef.current();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [assignmentId, active]);
}
