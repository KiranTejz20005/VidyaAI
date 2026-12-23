'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { LinkButton } from '@/app/student/_components/LinkButton';
import { Badge, Button, Dialog, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select } from '@/design-system';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import { fullName } from '@/lib/chat';

interface CommunityGroup {
  id: string;
  name: string;
  description?: string | null;
  type: string;
  memberCount: number;
  isMember: boolean;
  owner?: { id: string; firstName: string; lastName: string } | null;
}

const TYPE_LABELS: Record<string, string> = { PUBLIC: 'Public', PRIVATE: 'Private', INVITE_ONLY: 'Invite only' };
const REFRESH_MS = 30_000;

export default function GroupsPage() {
  const [groups, setGroups] = useState<CommunityGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [show, setShow] = useState('all');
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ data: CommunityGroup[] | null }>('/community/groups');
      setGroups(res.data.data ?? []);
      setError(null);
      loadedRef.current = true;
    } catch (err) {
      // A failed refresh keeps the list that is already on screen.
      if (!loadedRef.current) setError(apiErrorMessage(err, 'Groups could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const shown = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    return (groups ?? []).filter(
      (group) =>
        (show === 'all' || (show === 'mine') === group.isMember) &&
        (!wanted || `${group.name} ${group.description ?? ''}`.toLowerCase().includes(wanted)),
    );
  }, [groups, query, show]);

  const join = async (group: CommunityGroup) => {
    setJoiningId(group.id);
    try {
      await api.post(`/community/groups/${group.id}/join`);
      toast.success(`You joined ${group.name}`);
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'You could not be added to this group.'));
    } finally {
      setJoiningId(null);
    }
  };

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!groups) return <LoadingState lines={8} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Groups"
        subtitle="Study together with people in your school"
        actions={
          <Button onClick={() => setCreating(true)} icon={<Plus size={16} aria-hidden />}>
            Create a group
          </Button>
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="sm:w-72">
          <Input
            type="search"
            aria-label="Search groups"
            placeholder="Search groups"
            icon={<Search size={16} aria-hidden />}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="sm:w-52">
          <Select
            aria-label="Which groups to show"
            value={show}
            onChange={(event) => setShow(event.target.value)}
            options={[
              { value: 'all', label: 'All groups' },
              { value: 'mine', label: 'My groups' },
              { value: 'other', label: 'Groups I can join' },
            ]}
          />
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={<Users size={36} aria-hidden />}
          title={groups.length === 0 ? 'No groups yet' : 'No groups match'}
          description={groups.length === 0 ? 'Create the first one for your class or club.' : 'Try another search or filter.'}
        />
      ) : (
        <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((group) => (
            <li key={group.id} className="flex flex-col rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 text-base font-bold break-words text-neutral-900">{group.name}</h2>
                <Badge variant="draft">{TYPE_LABELS[group.type] ?? 'Class'}</Badge>
              </div>
              <p className="mt-2 line-clamp-3 flex-1 text-sm leading-relaxed text-neutral-600">{group.description || 'No description yet.'}</p>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-neutral-100 pt-4">
                <p className="min-w-0 text-xs text-neutral-600">
                  <span className="block font-semibold">
                    {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                  </span>
                  {group.owner && <span className="block truncate">Started by {fullName(group.owner)}</span>}
                </p>
                {group.isMember ? (
                  <LinkButton href={`/student/community/groups/${group.id}`}>
                    Open<span className="sr-only"> {group.name}</span>
                  </LinkButton>
                ) : group.type === 'PUBLIC' ? (
                  <Button size="sm" variant="secondary" loading={joiningId === group.id} onClick={() => void join(group)} aria-label={`Join ${group.name}`}>
                    Join
                  </Button>
                ) : (
                  <span className="shrink-0 text-xs font-medium text-neutral-500">Ask the owner to invite you</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <CreateGroupDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          void load();
        }}
      />
    </div>
  );
}

const EMPTY_GROUP = { name: '', description: '', type: 'PUBLIC' };

function CreateGroupDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState(EMPTY_GROUP);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The API refuses names shorter than three characters.
  const valid = form.name.trim().length >= 3;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.post('/community/groups', { name: form.name.trim(), description: form.description.trim(), type: form.type });
      toast.success('Group created');
      setForm(EMPTY_GROUP);
      onCreated();
    } catch (err) {
      setError(apiErrorMessage(err, 'The group could not be created.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create a group"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="new-group" loading={saving} disabled={!valid}>
            Create group
          </Button>
        </>
      }
    >
      <form id="new-group" onSubmit={submit} className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <Input
          label="Name (at least 3 characters)"
          required
          minLength={3}
          maxLength={100}
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
        />
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-neutral-700">
          What is it for? (optional)
          <textarea
            rows={3}
            maxLength={2000}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            className="ds-focus w-full resize-y rounded-xl border border-neutral-200 bg-white px-3.5 py-2.5 font-normal text-neutral-900"
          />
        </label>
        <Select
          label="Who can join"
          value={form.type}
          onChange={(event) => setForm({ ...form, type: event.target.value })}
          options={[
            { value: 'PUBLIC', label: 'Anyone in my school' },
            { value: 'INVITE_ONLY', label: 'Listed, but only people I invite' },
            { value: 'PRIVATE', label: 'Hidden, only people I invite' },
          ]}
        />
      </form>
    </Dialog>
  );
}
