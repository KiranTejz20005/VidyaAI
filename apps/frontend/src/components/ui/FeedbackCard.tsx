'use client';

import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FeedbackPrompt, type Rating } from '@/components/remold/feedback-prompt';
import { useAiFeedback, type FeedbackTargetType } from '@/hooks/useAiFeedback';

interface FeedbackCardProps {
  targetType: FeedbackTargetType;
  targetId: string;
  question?: string;
  className?: string;
}

/** Full feedback card for AI output (thumbs, reasons, comment), saved to the server and restored on return. */
export function FeedbackCard({ targetType, targetId, question, className }: FeedbackCardProps) {
  const feedback = useAiFeedback(targetType, targetId);
  const [rating, setRating] = useState<Rating | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);

  // A new target starts clean; an answer given earlier is shown as already sent.
  useEffect(() => {
    setRating(null);
    setReasons([]);
    setComment('');
    setSent(false);
  }, [targetType, targetId]);

  useEffect(() => {
    if (!feedback.stored) return;
    setRating(feedback.stored.rating === 'POSITIVE' ? 'up' : 'down');
    setReasons(feedback.stored.tags);
    setComment(feedback.stored.comment ?? '');
    setSent(true);
  }, [feedback.stored]);

  const send = async () => {
    if (!rating) return;
    const saved = await feedback.submit({
      rating: rating === 'up' ? 'POSITIVE' : 'NEGATIVE',
      tags: reasons.length ? reasons : undefined,
      comment: comment.trim() || undefined,
    });
    if (saved) setSent(true);
    else toast.error("Couldn't save your feedback. Please try again.");
  };

  return (
    <div className={className}>
      <FeedbackPrompt
        rating={rating}
        onRatingChange={setRating}
        reasons={reasons}
        onReasonsChange={setReasons}
        comment={comment}
        onCommentChange={setComment}
        sending={feedback.sending}
        sent={sent}
        onSend={send}
        question={question}
      />
    </div>
  );
}
