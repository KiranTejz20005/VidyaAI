'use client';

import { useParams } from 'next/navigation';
import { EvaluationReview } from '@/components/grader/EvaluationReview';

export default function GradeReviewPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <div className="dashboard-view" style={{ padding: '20px var(--page-pad)' }}>
      <EvaluationReview key={id} submissionId={id} backHref="/grader" backLabel="Back to the grader" />
    </div>
  );
}
