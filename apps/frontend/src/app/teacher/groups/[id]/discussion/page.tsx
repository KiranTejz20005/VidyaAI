'use client';

import { useParams } from 'next/navigation';
import { GroupChat } from '@/components/community/GroupChat';

export default function TeacherGroupDiscussionPage() {
  const { id } = useParams<{ id: string }>();
  return <GroupChat groupId={id} backHref="/teacher/groups" />;
}
