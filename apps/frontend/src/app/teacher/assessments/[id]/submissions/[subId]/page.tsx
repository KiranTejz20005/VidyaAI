'use client';

import { useParams } from 'next/navigation';
import { EvaluationReview } from '@/components/grader/EvaluationReview';

export default function SubmissionEvaluationPage() {
  const { id, subId } = useParams<{ id: string; subId: string }>();
  return (
    <EvaluationReview
      key={subId}
      submissionId={subId}
      backHref={`/teacher/assessments/${id}/submissions`}
      backLabel="Back to submissions"
    />
  );
}
