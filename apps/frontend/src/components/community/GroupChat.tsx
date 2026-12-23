'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { ArrowLeft, Loader2, Search, Send, UserMinus, UserPlus, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import { fullName, roleLabel } from '@/lib/chat';
import { useAuthStore } from '@/store/auth.store';
import { useSocketStore } from '@/store/socket.store';
import { useGroupSocket } from '@/hooks/useGroupSocket';
import { useStickToBottom } from '@/hooks/useStickToBottom';
import { Avatar, Button, Dialog, ErrorState, Input, LoadingState, useConfirm } from '@/design-system';

interface GroupMember {
  role: string;
  user: { id: string; firstName: string; lastName: string; role: string };
}

interface InviteCandidate {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

const ACK_TIMEOUT_MS = 10_000;
const nextTempId = () => `temp-${Date.now()}`;

/** Group chat, used by both the teacher and the student portal. */
export function GroupChat({ groupId, backHref }: { groupId: string; backHref: string }) {
  const askConfirm = useConfirm();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;

  const { messages, presence, typingUsers, connected, setInitialMessages } = useSocketStore();
  const { sendMessage, sendTyping } = useGroupSocket(userId, groupId);

  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [showMembers, setShowMembers] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const { listRef, onScroll } = useStickToBottom(messages, loading ? null : groupId, userId);

  const loadMembers = useCallback(async () => {
    const res = await api.get<{ data: GroupMember[] }>(`/community/groups/${groupId}/members`);
    setMembers(res.data.data ?? []);
  }, [groupId]);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setLoadError(null);
    setInitialMessages([]);
    try {
      const [, messagesRes] = await Promise.all([
        loadMembers(),
        api.get(`/community/groups/${groupId}/messages?limit=100`),
      ]);
      setInitialMessages(messagesRes.data.data ?? []);
    } catch (err) {
      setLoadError(apiErrorMessage(err, 'Could not load this group chat.'));
    } finally {
      setLoading(false);
    }
  }, [groupId, userId, loadMembers, setInitialMessages]);

  useEffect(() => {
    load();
  }, [load]);

  const deliver = (content: string) => {
    if (!user) return;
    const tempId = nextTempId();
    const store = useSocketStore.getState();
    store.addOptimisticMessage({
      id: tempId,
      tempId,
      senderId: user.id,
      sender: { id: user.id, firstName: user.firstName, lastName: user.lastName },
      message: content,
      createdAt: new Date().toISOString(),
      status: 'sending',
    });
    if (!store.connected) {
      store.markMessageFailed(tempId);
      return;
    }
    sendMessage(content, tempId);
    // The socket only reports some failures, so an unacknowledged message counts as failed.
    window.setTimeout(() => {
      const pending = useSocketStore.getState().messages.find((m) => m.id === tempId);
      if (pending?.status === 'sending') useSocketStore.getState().markMessageFailed(tempId);
    }, ACK_TIMEOUT_MS);
  };

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content) return;
    sendTyping(false);
    setDraft('');
    deliver(content);
  };

  const retry = (id: string, content: string) => {
    setInitialMessages(useSocketStore.getState().messages.filter((m) => m.id !== id));
    deliver(content);
  };

  const handleRemove = async (member: GroupMember) => {
    const name = fullName(member.user);
    const ok = await askConfirm({
      title: 'Remove member',
      message: `Remove ${name} from this group?`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.post(`/community/groups/${groupId}/kick`, { memberId: member.user.id });
      setMembers((prev) => prev.filter((m) => m.user.id !== member.user.id));
      toast.success(`${name} was removed`);
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to remove member'));
    }
  };

  if (loading) return <LoadingState lines={6} />;
  if (loadError) return <ErrorState message={loadError} onRetry={load} />;

  const isOwner = members.some((m) => m.user.id === userId && m.role === 'OWNER');
  const isOnline = (id: string) => presence[id] === 'ONLINE' || (id === userId && connected);
  const onlineCount = members.filter((m) => isOnline(m.user.id)).length;
  const typing = [...typingUsers].filter((id) => id !== userId);

  const memberList = (
    <MemberList
      members={members}
      currentUserId={userId}
      isOnline={isOnline}
      onRemove={isOwner ? handleRemove : undefined}
    />
  );
  const inviteButton = isOwner && (
    <Button size="sm" variant="secondary" icon={<UserPlus size={14} />} onClick={() => setShowInvite(true)}>
      Invite
    </Button>
  );

  return (
    <div className="flex h-[calc(100dvh-190px)] min-h-[420px] w-full gap-4 lg:h-[calc(100dvh-150px)]">
      <section
        aria-label="Group discussion"
        className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-card)]"
      >
        <header className="flex min-h-16 items-center gap-3 border-b border-[var(--border)] px-3 sm:px-5">
          <Button
            variant="ghost"
            aria-label="Back to groups"
            icon={<ArrowLeft size={20} />}
            onClick={() => router.push(backHref)}
          />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold text-[var(--text-primary)]">Group discussion</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {connected ? `${onlineCount} of ${members.length} online` : 'Not connected. Reconnecting…'}
            </p>
          </div>
          <div className="lg:hidden">
            <Button size="sm" variant="secondary" icon={<Users size={14} />} onClick={() => setShowMembers(true)}>
              Members
            </Button>
          </div>
        </header>

        <div ref={listRef} onScroll={onScroll} className="flex flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-6">
          {messages.length === 0 ? (
            <div className="m-auto max-w-sm text-center">
              <p className="font-semibold text-[var(--text-primary)]">No messages yet</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">Send the first message to start the conversation.</p>
            </div>
          ) : (
            messages.map((msg) => {
              const senderId = msg.sender?.id ?? msg.senderId;
              const mine = senderId === userId;
              const name = mine ? 'You' : fullName(msg.sender);
              const content = msg.message ?? msg.content ?? '';
              return (
                <div key={msg.id} className={`flex items-end gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
                  <Avatar name={fullName(msg.sender)} imageUrl={msg.sender?.avatar} size="sm" />
                  <div className={`flex min-w-0 max-w-[80%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div className="mb-1 flex items-baseline gap-2 px-1">
                      <span className="text-xs font-bold text-[var(--text-primary)]">{name}</span>
                      <time dateTime={msg.createdAt} className="text-[11px] text-[var(--text-secondary)]">
                        {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </time>
                    </div>
                    <p
                      className={`max-w-full whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                        mine
                          ? 'rounded-br-sm bg-neutral-900 text-white'
                          : 'rounded-bl-sm border border-[var(--border)] bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      }`}
                    >
                      {content}
                    </p>
                    {msg.status === 'sending' && <span className="mt-1 text-[11px] text-[var(--text-secondary)]">Sending…</span>}
                    {msg.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => retry(msg.id, content)}
                        className="ds-focus mt-1 min-h-8 rounded text-xs font-semibold text-red-700 underline"
                      >
                        Not sent. Try again
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-[var(--border)] p-3 sm:p-4">
          <p aria-live="polite" className="h-5 px-2 text-xs italic text-[var(--text-secondary)]">
            {typing.length > 0 &&
              `${typing.map((id) => members.find((m) => m.user.id === id)?.user.firstName ?? 'Someone').join(', ')} ${typing.length === 1 ? 'is' : 'are'} typing…`}
          </p>
          <form onSubmit={handleSend} className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                aria-label="Message"
                placeholder="Type a message…"
                autoComplete="off"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  sendTyping(e.target.value.trim().length > 0);
                }}
                onBlur={() => sendTyping(false)}
              />
            </div>
            <Button type="submit" aria-label="Send message" icon={<Send size={18} />} disabled={!draft.trim()} />
          </form>
        </div>
      </section>

      <aside
        aria-label="Group members"
        className="hidden w-[280px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] lg:flex"
      >
        <div className="flex min-h-16 items-center justify-between gap-2 border-b border-[var(--border)] px-5">
          <h2 className="text-sm font-extrabold text-[var(--text-primary)]">Members ({members.length})</h2>
          {inviteButton}
        </div>
        <div className="flex-1 overflow-y-auto p-3">{memberList}</div>
      </aside>

      <Dialog open={showMembers} onClose={() => setShowMembers(false)} title={`Members (${members.length})`} size="sm">
        {inviteButton && <div className="mb-3">{inviteButton}</div>}
        {memberList}
      </Dialog>

      <InviteDialog
        open={showInvite}
        groupId={groupId}
        onClose={() => setShowInvite(false)}
        onInvited={() => loadMembers().catch(() => toast.error('Invited, but the member list could not be refreshed.'))}
      />
    </div>
  );
}

function MemberList({
  members,
  currentUserId,
  isOnline,
  onRemove,
}: {
  members: GroupMember[];
  currentUserId?: string;
  isOnline: (id: string) => boolean;
  onRemove?: (member: GroupMember) => void;
}) {
  const sorted = [...members].sort((a, b) => Number(isOnline(b.user.id)) - Number(isOnline(a.user.id)));
  return (
    <ul className="flex flex-col gap-1">
      {sorted.map((member) => {
        const name = member.user.id === currentUserId ? 'You' : fullName(member.user);
        return (
          <li key={member.user.id} className="flex min-h-12 items-center gap-3 rounded-xl p-2">
            <Avatar name={fullName(member.user)} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{name}</p>
              <p className="truncate text-xs text-[var(--text-secondary)]">
                {[member.role === 'OWNER' ? 'Owner' : roleLabel(member.user.role), isOnline(member.user.id) ? 'Online' : 'Offline']
                  .filter(Boolean)
                  .join(' • ')}
              </p>
            </div>
            {onRemove && member.user.id !== currentUserId && (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove ${name} from the group`}
                icon={<UserMinus size={16} />}
                onClick={() => onRemove(member)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function InviteDialog({
  open,
  groupId,
  onClose,
  onInvited,
}: {
  open: boolean;
  groupId: string;
  onClose: () => void;
  onInvited: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<InviteCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get<{ data: InviteCandidate[] }>('/community/users/search', {
          params: { q: query.trim(), excludeGroupId: groupId },
        });
        if (cancelled) return;
        setResults(res.data.data ?? []);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Search failed. Please try again.'));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, groupId]);

  const invite = async (person: InviteCandidate) => {
    setInvitingId(person.id);
    try {
      await api.post(`/community/groups/${groupId}/invite`, { inviteeIdentifier: person.id });
      toast.success(`${fullName(person)} was added`);
      setResults((prev) => prev.filter((u) => u.id !== person.id));
      onInvited();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to invite member'));
    } finally {
      setInvitingId(null);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Invite members">
      <Input
        type="search"
        aria-label="Search people"
        placeholder="Search by name or e-mail"
        icon={<Search size={16} />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="mt-4 flex max-h-[320px] min-h-[150px] flex-col gap-1 overflow-y-auto">
        {searching ? (
          <Loader2 className="m-auto animate-spin text-[var(--text-secondary)] motion-reduce:animate-none" aria-label="Searching" />
        ) : error ? (
          <p role="alert" className="m-auto text-sm text-red-700">{error}</p>
        ) : results.length === 0 ? (
          <p className="m-auto text-sm text-[var(--text-secondary)]">No matching people found.</p>
        ) : (
          results.map((person) => (
            <div key={person.id} className="flex items-center gap-3 rounded-xl p-2">
              <Avatar name={fullName(person)} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{fullName(person)}</p>
                <p className="truncate text-xs text-[var(--text-secondary)]">{person.email}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                aria-label={`Invite ${fullName(person)}`}
                loading={invitingId === person.id}
                onClick={() => invite(person)}
              >
                Invite
              </Button>
            </div>
          ))
        )}
      </div>
    </Dialog>
  );
}
