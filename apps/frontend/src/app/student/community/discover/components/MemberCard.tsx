'use client';

import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { Avatar, Badge, Card } from '@/design-system';
import { canUseDirectMessages, roleLabel } from '@/lib/chat';
import type { Member } from '../types';

export function MemberCard({ member }: { member: Member }) {
  return (
    <Card className="flex h-full flex-col">
      <div className="flex items-start gap-3">
        <Avatar name={member.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-base font-semibold text-[var(--text-primary)]">{member.name}</h2>
          <p className="truncate text-sm text-[var(--text-secondary)]">{member.email}</p>
          <div className="mt-2"><Badge>{roleLabel(member.role)}</Badge></div>
        </div>
      </div>
      {canUseDirectMessages(member.role) && (
        <Link
          href={`/student/community/messages?to=${member.id}`}
          aria-label={`Message ${member.name}`}
          className="ds-focus ds-press mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <MessageCircle size={15} aria-hidden /> Message
        </Link>
      )}
    </Card>
  );
}
