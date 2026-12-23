'use client';

import { useState } from 'react';
import { Search, UserPlus, Users } from 'lucide-react';
import { InviteMembersDialog } from '@/components/ui/InviteMembersDialog';
import { Button, EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';
import { MemberCard } from './components/MemberCard';
import { useDiscoverMembers } from './hooks/useDiscoverMembers';
import type { RoleFilter } from './types';

const ROLE_FILTERS: { value: RoleFilter; label: string }[] = [
  { value: 'ALL', label: 'Everyone' },
  { value: 'STUDENT', label: 'Students' },
  { value: 'TEACHER', label: 'Teachers' },
  { value: 'ADMIN', label: 'Admins' },
];

export default function DiscoverPage() {
  const [inviting, setInviting] = useState(false);
  const { members, loading, error, searchQuery, setSearchQuery, selectedRole, setSelectedRole, refresh } = useDiscoverMembers();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="People"
        subtitle="Find classmates and staff in your school."
        actions={<Button icon={<UserPlus size={16} />} onClick={() => setInviting(true)}>Invite people</Button>}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter by role" className="flex flex-wrap gap-2">
          {ROLE_FILTERS.map(({ value, label }) => (
            <Button key={value} size="sm" variant={selectedRole === value ? 'primary' : 'secondary'} aria-pressed={selectedRole === value} onClick={() => setSelectedRole(value)}>
              {label}
            </Button>
          ))}
        </div>
        <div className="w-full sm:w-72">
          <Input
            type="search"
            aria-label="Search people"
            placeholder="Search by name or e-mail"
            icon={<Search size={16} />}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <LoadingState lines={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : members.length === 0 ? (
        <EmptyState
          icon={<Users size={28} />}
          title="Nobody found"
          description="Try another name or e-mail, or show everyone."
          action={() => {
            setSearchQuery('');
            setSelectedRole('ALL');
          }}
          actionLabel="Clear filters"
        />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-4">
          {members.map((member) => <li key={member.id}><MemberCard member={member} /></li>)}
        </ul>
      )}

      <InviteMembersDialog isOpen={inviting} onClose={() => setInviting(false)} />
    </div>
  );
}
