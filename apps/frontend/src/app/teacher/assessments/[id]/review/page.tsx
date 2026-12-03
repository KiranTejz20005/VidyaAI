'use client';

import { useParams } from 'next/navigation';
import { ReviewWorkspace } from '@/components/assessment/review/ReviewWorkspace';

export default function AssessmentReviewPage() {
  const params = useParams();
  return <ReviewWorkspace assignmentId={params.id as string} />;
}
