import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { DiscoverService, filterMembers } from '../discover.service';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const respond = (users: unknown) => vi.mocked(api.get).mockResolvedValue({ data: { data: users } });

describe('DiscoverService.fetchOrgMembers', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns only what the API sent, with no invented status or department', async () => {
    respond([{ id: 'u1', firstName: 'Alice', lastName: 'Smith', email: 'alice@school.test', role: 'STUDENT' }]);
    expect(await DiscoverService.fetchOrgMembers()).toEqual([
      { id: 'u1', name: 'Alice Smith', email: 'alice@school.test', role: 'STUDENT' },
    ]);
    expect(api.get).toHaveBeenCalledWith('/chat/users');
  });

  it('falls back to the e-mail for a nameless account and collapses role aliases', async () => {
    respond([{ id: 'u2', email: 'bob@school.test', role: 'FACULTY' }]);
    expect(await DiscoverService.fetchOrgMembers()).toEqual([
      { id: 'u2', name: 'bob@school.test', email: 'bob@school.test', role: 'TEACHER' },
    ]);
  });

  it('handles an empty organization', async () => {
    respond(undefined);
    expect(await DiscoverService.fetchOrgMembers()).toEqual([]);
  });
});

describe('filterMembers', () => {
  const members = [
    { id: '1', name: 'Alice Smith', email: 'alice@school.test', role: 'STUDENT' },
    { id: '2', name: 'Bob Jones', email: 'bob@school.test', role: 'TEACHER' },
  ];

  it('matches name or e-mail and role together', () => {
    expect(filterMembers(members, ' SMITH ', 'ALL').map((m) => m.id)).toEqual(['1']);
    expect(filterMembers(members, 'school.test', 'TEACHER').map((m) => m.id)).toEqual(['2']);
    expect(filterMembers(members, 'alice', 'TEACHER')).toEqual([]);
  });
});
