'use client';

import { useParams } from 'next/navigation';
import { GroupChat } from '@/components/community/GroupChat';

export default function StudentGroupChatPage() {
  const { groupId } = useParams<{ groupId: string }>();
  return <GroupChat groupId={groupId} backHref="/student/community/groups" />;
}
