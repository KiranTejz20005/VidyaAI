'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

export type FeedbackTargetType = 'tutor_message' | 'lesson_plan' | 'ai_generation';
export type FeedbackRating = 'POSITIVE' | 'NEGATIVE';

export interface FeedbackDetails {
  rating: FeedbackRating;
  tags?: string[];
  comment?: string;
}

interface Envelope<T> {
  data: T;
}

interface StoredFeedback {
  rating: FeedbackRating;
  tags: string[];
  comment: string | null;
}

/**
 * Feedback on one piece of AI output, persisted per user.
 * Restores an earlier answer for the same target so the user isn't asked twice.
 */
export function useAiFeedback(targetType: FeedbackTargetType, targetId?: string) {
  const [stored, setStored] = useState<StoredFeedback | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    setStored(null);
    api
      .get<Envelope<StoredFeedback | null>>('/feedback/mine', { params: { targetType, targetId } })
      .then((res) => {
        if (!cancelled) setStored(res.data?.data ?? null);
      })
      .catch(() => {
        // Not being able to restore an earlier answer must never block giving feedback.
      });
    return () => {
      cancelled = true;
    };
  }, [targetType, targetId]);

  /** Resolves true when the feedback was saved. Without a target there is nothing to attach it to. */
  const submit = useCallback(
    async (details: FeedbackDetails): Promise<boolean> => {
      if (!targetId) return false;
      setSending(true);
      try {
        const res = await api.post<Envelope<StoredFeedback>>('/feedback', {
          targetType,
          targetId,
          rating: details.rating,
          tags: details.tags,
          comment: details.comment,
        });
        const saved = res.data?.data;
        setStored({
          rating: saved?.rating ?? details.rating,
          tags: saved?.tags ?? details.tags ?? [],
          comment: saved?.comment ?? details.comment ?? null,
        });
        return true;
      } catch {
        return false;
      } finally {
        setSending(false);
      }
    },
    [targetType, targetId]
  );

  return { stored, sending, submit, canSubmit: Boolean(targetId) };
}
