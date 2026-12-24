import { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/api-error';
import { DiscoverService, filterMembers } from '../services/discover.service';
import type { Member, RoleFilter } from '../types';

export function useDiscoverMembers() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRole, setSelectedRole] = useState<RoleFilter>('ALL');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setMembers(await DiscoverService.fetchOrgMembers());
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the people in your school.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return {
    members: filterMembers(members, searchQuery, selectedRole),
    loading,
    error,
    searchQuery,
    setSearchQuery,
    selectedRole,
    setSelectedRole,
    refresh,
  };
}
