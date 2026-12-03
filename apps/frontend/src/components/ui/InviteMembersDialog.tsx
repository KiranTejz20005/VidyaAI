'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import {
  InviteTeam,
  personFromEmail,
  type InviteTeamValue,
  type Person,
} from '@/components/remold/invite-team';

interface InviteMembersDialogProps {
  isOpen: boolean;
  onClose: () => void;
  triggerButton?: React.ReactNode;
}

interface CommunityMember {
  id?: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  role?: string | null;
}

interface PendingInvitation {
  id: string;
  email: string;
}

interface InviteResult {
  email: string;
  status: 'sent' | 'skipped';
  emailSent?: boolean;
}

interface Envelope<T> {
  status?: string;
  success?: boolean;
  data: T;
}

const EMPTY_VALUE: InviteTeamValue = { draft: '', chips: [], pending: [], team: [] };

function memberToPerson(member: CommunityMember): Person | null {
  if (!member.email) return null;
  const base = personFromEmail(member.email.toLowerCase());
  const first = member.firstName?.trim() ?? '';
  const last = member.lastName?.trim() ?? '';
  const name = `${first} ${last}`.trim();
  const role = member.role ? member.role.charAt(0) + member.role.slice(1).toLowerCase() : undefined;
  if (!name) return { ...base, role };
  return {
    ...base,
    name,
    firstName: first || name,
    initials: ((first[0] ?? '') + (last[0] ?? '') || name[0]).toUpperCase(),
    role,
  };
}

function errorMessage(error: unknown, fallback: string): string {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return message || fallback;
}

export function InviteMembersDialog({ isOpen, onClose }: InviteMembersDialogProps) {
  const [value, setValue] = useState<InviteTeamValue>(EMPTY_VALUE);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  // Real members + the invitations this user already has outstanding.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    Promise.allSettled([
      api.get<Envelope<CommunityMember[]>>('/community/members'),
      api.get<Envelope<PendingInvitation[]>>('/community/invitations'),
    ]).then(([members, invitations]) => {
      if (cancelled) return;
      const team =
        members.status === 'fulfilled'
          ? (members.value.data?.data ?? []).map(memberToPerson).filter((p): p is Person => p !== null)
          : [];
      const pending =
        invitations.status === 'fulfilled'
          ? (invitations.value.data?.data ?? []).map((invite) => personFromEmail(invite.email))
          : [];
      setValue((current) => ({ ...current, team, pending }));
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const settle = useCallback(
    (update: (current: InviteTeamValue) => InviteTeamValue) => setValue((current) => update(current)),
    []
  );

  const sendInvites = useCallback(
    async (people: Person[]) => {
      const emails = people.map((person) => person.email);
      const drop = (rejected: Set<string>, note: string) =>
        settle((current) => ({
          ...current,
          pending: current.pending.filter((person) => !rejected.has(person.email)),
          note,
          tone: 'bad',
        }));

      try {
        const res = await api.post<Envelope<InviteResult[]>>('/community/invitations', { emails });
        const results = res.data?.data ?? [];
        const skipped = new Set(results.filter((r) => r.status === 'skipped').map((r) => r.email));
        const undelivered = results.filter((r) => r.status === 'sent' && r.emailSent === false);

        if (skipped.size) {
          drop(
            skipped,
            skipped.size === 1
              ? `${[...skipped][0]} can't be invited — they may already have an account or an invitation`
              : `${skipped.size} addresses can't be invited — they may already have an account or an invitation`
          );
        }
        const delivered = results.length - skipped.size - undelivered.length;
        if (delivered > 0) {
          toast.success(delivered === 1 ? 'Invitation sent' : `${delivered} invitations sent`);
        }
        if (undelivered.length) {
          toast.error(
            `Invitation created for ${undelivered.map((r) => r.email).join(', ')}, but the email couldn't be delivered.`
          );
        }
      } catch (error) {
        drop(new Set(emails), errorMessage(error, "Couldn't send the invitation. Try again."));
      }
    },
    [settle]
  );

  const revokeInvite = useCallback(
    async (person: Person) => {
      try {
        await api.delete('/community/invitations', { params: { email: person.email } });
        toast.success('Invitation cancelled');
      } catch (error) {
        // Put it back: the invitation is still live on the server.
        settle((current) => ({
          ...current,
          pending: current.pending.some((p) => p.email === person.email)
            ? current.pending
            : [...current.pending, person],
          note: errorMessage(error, "Couldn't cancel the invitation. Try again."),
          tone: 'bad',
        }));
      }
    },
    [settle]
  );

  const handleChange = (next: InviteTeamValue) => {
    const before = new Set(latest.current.pending.map((person) => person.email));
    const after = new Set(next.pending.map((person) => person.email));
    const added = next.pending.filter((person) => !before.has(person.email));
    const removed = latest.current.pending.filter((person) => !after.has(person.email));

    setValue(next);
    if (added.length) void sendInvites(added);
    // Removals that come from our own rollback (settle) never pass through here, so these are user revokes.
    removed.forEach((person) => void revokeInvite(person));
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Invite new members"
      className="fixed inset-0 z-100 flex items-center justify-center overflow-y-auto p-4"
    >
      <div onClick={onClose} className="fixed inset-0 bg-black/40" />

      <div className="relative z-101 my-auto w-full max-w-md">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute -top-3 -right-3 z-10 flex size-8 cursor-pointer items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-500 shadow-sm transition-colors duration-150 hover:text-neutral-900"
        >
          <X size={16} />
        </button>
        <InviteTeam value={value} onValueChange={handleChange} title="Invite classmates" />
      </div>
    </div>
  );
}
