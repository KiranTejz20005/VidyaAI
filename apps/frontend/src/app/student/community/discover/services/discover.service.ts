import { api } from '@/lib/api';
import { normalizeRole } from '@/lib/roles';
import type { Member, RoleFilter } from '../types';

interface ApiMember {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email: string;
  role: string;
}

export const DiscoverService = {
  async fetchOrgMembers(): Promise<Member[]> {
    const res = await api.get<{ data?: ApiMember[] }>('/chat/users');
    return (res.data?.data ?? []).map((user) => ({
      id: user.id,
      name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email,
      email: user.email,
      role: normalizeRole(user.role),
    }));
  },
};

export function filterMembers(members: Member[], query: string, role: RoleFilter): Member[] {
  const q = query.trim().toLowerCase();
  return members.filter(
    (member) =>
      (role === 'ALL' || member.role === role) && `${member.name} ${member.email}`.toLowerCase().includes(q),
  );
}
