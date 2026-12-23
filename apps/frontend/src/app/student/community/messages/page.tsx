'use client';

import { FormEvent, Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, MessageCircle, Plus, Search, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import { buildDmId, canUseDirectMessages, dayLabel, dmRecipientId, formatRelativeTime, fullName, mergePolledMessages, roleLabel } from '@/lib/chat';
import { useStickToBottom } from '@/hooks/useStickToBottom';
import { useAuthStore } from '@/store/auth.store';
import { Avatar, Button, Dialog, EmptyState, ErrorState, Input, LoadingState } from '@/design-system';

interface Conversation {
  id: string;
  name: string;
  recipientId?: string;
  role?: string;
  lastMessage?: string;
  lastMessageTime?: string;
}

interface OrgUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
}

interface DirectMessage {
  id: string;
  conversationId: string;
  senderId: string;
  message: string;
  createdAt: string;
}

const POLL_MS = 3000;
const MAX_LENGTH = 4000;

function Messages() {
  const userId = useAuthStore((s) => s.user?.id) ?? '';
  const openWith = useSearchParams().get('to');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [people, setPeople] = useState<OrgUser[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);

  const loadConversations = useCallback(async () => {
    const res = await api.get<{ data: Conversation[] }>('/chat/conversations');
    setConversations(res.data.data ?? []);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [, users] = await Promise.all([loadConversations(), api.get<{ data: OrgUser[] }>('/chat/users')]);
      setPeople((users.data.data ?? []).filter((person) => canUseDirectMessages(person.role)));
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load your messages.'));
    } finally {
      setLoading(false);
    }
  }, [loadConversations]);

  useEffect(() => {
    if (!userId) return;
    load();
    // A failed background refresh is retried by the next one.
    const timer = setInterval(() => loadConversations().catch(() => undefined), POLL_MS);
    return () => clearInterval(timer);
  }, [userId, load, loadConversations]);

  useEffect(() => {
    if (openWith && userId && openWith !== userId) setActiveId(buildDmId(userId, openWith));
  }, [openWith, userId]);

  if (loading) return <LoadingState lines={6} />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  const recipient = activeId ? people.find((p) => p.id === dmRecipientId(activeId, userId)) : undefined;
  const existing = conversations.find((c) => c.id === activeId);
  const active = activeId
    ? { name: existing?.name ?? (recipient ? fullName(recipient) : 'Conversation'), role: existing?.role ?? recipient?.role }
    : null;

  return (
    <div className="flex h-[calc(100dvh-190px)] min-h-[420px] w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] lg:h-[calc(100dvh-150px)]">
      <aside
        aria-label="Conversations"
        className={`${activeId ? 'hidden md:flex' : 'flex'} w-full flex-col border-[var(--border)] md:w-[300px] md:shrink-0 md:border-r`}
      >
        <div className="flex min-h-16 items-center justify-between gap-2 border-b border-[var(--border)] px-4">
          <h1 className="text-lg font-bold text-[var(--text-primary)]">Messages</h1>
          <Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => setComposing(true)}>New</Button>
        </div>
        <ul className="flex-1 overflow-y-auto p-2">
          {conversations.length === 0 && (
            <li className="px-4 py-10 text-center text-sm text-[var(--text-secondary)]">No conversations yet.</li>
          )}
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                aria-current={c.id === activeId ? 'true' : undefined}
                onClick={() => setActiveId(c.id)}
                className={`ds-focus flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors hover:bg-[var(--bg-hover)] ${c.id === activeId ? 'bg-[var(--bg-hover)]' : ''}`}
              >
                <Avatar name={c.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]">{c.name}</span>
                    <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">{formatRelativeTime(c.lastMessageTime)}</span>
                  </span>
                  <span className="block truncate text-xs text-[var(--text-secondary)]">{c.lastMessage}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section aria-label="Conversation" className={`${activeId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {activeId && active ? (
          <Thread
            key={activeId}
            conversationId={activeId}
            name={active.name}
            role={active.role}
            userId={userId}
            onBack={() => setActiveId(null)}
            onSent={() => loadConversations().catch(() => undefined)}
          />
        ) : (
          <EmptyState
            icon={<MessageCircle size={28} />}
            title="Choose a conversation"
            description="Pick someone on the left, or start a new conversation."
            action={() => setComposing(true)}
            actionLabel="New conversation"
          />
        )}
      </section>

      <NewConversationDialog
        open={composing}
        people={people}
        onClose={() => setComposing(false)}
        onPick={(person) => {
          setActiveId(buildDmId(userId, person.id));
          setComposing(false);
        }}
      />
    </div>
  );
}

function Thread({
  conversationId,
  name,
  role,
  userId,
  onBack,
  onSent,
}: {
  conversationId: string;
  name: string;
  role?: string;
  userId: string;
  onBack: () => void;
  onSent: () => void;
}) {
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const { listRef, onScroll } = useStickToBottom(messages, loading ? null : conversationId, userId);

  const refresh = useCallback(async () => {
    const res = await api.get<{ data: DirectMessage[] }>(`/chat/messages/${conversationId}`);
    setMessages((prev) => mergePolledMessages(prev, res.data.data ?? []));
    setError(null);
  }, [conversationId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await refresh();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load this conversation.'));
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    load();
    const timer = setInterval(() => refresh().catch(() => undefined), POLL_MS);
    return () => clearInterval(timer);
  }, [load, refresh]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await api.post<{ data: DirectMessage }>('/chat/messages', { conversationId, message: text });
      const saved = res.data.data;
      // A poll may already have delivered it.
      setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
      setDraft('');
      onSent();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Message was not sent'));
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <header className="flex min-h-16 items-center gap-3 border-b border-[var(--border)] px-3 sm:px-5">
        <span className="md:hidden">
          <Button variant="ghost" aria-label="Back to conversations" icon={<ArrowLeft size={20} />} onClick={onBack} />
        </span>
        <Avatar name={name} />
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">{name}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{roleLabel(role)}</p>
        </div>
      </header>

      <div ref={listRef} onScroll={onScroll} className="flex flex-1 flex-col gap-2 overflow-y-auto p-4 sm:p-6">
        {loading ? (
          <LoadingState lines={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : messages.length === 0 ? (
          <p className="m-auto text-sm text-[var(--text-secondary)]">No messages yet. Say hello.</p>
        ) : (
          messages.map((message, index) => {
            const mine = message.senderId === userId;
            const day = dayLabel(message.createdAt);
            const newDay = index === 0 || dayLabel(messages[index - 1].createdAt) !== day;
            return (
              <div key={message.id} className="flex flex-col">
                {newDay && <p className="my-3 text-center text-xs font-semibold text-[var(--text-secondary)]">{day}</p>}
                <div className={`flex max-w-[80%] flex-col ${mine ? 'items-end self-end' : 'items-start self-start'}`}>
                  <p
                    className={`max-w-full whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      mine ? 'rounded-br-sm bg-neutral-900 text-white' : 'rounded-bl-sm bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    }`}
                  >
                    {message.message}
                  </p>
                  <time dateTime={message.createdAt} className="mt-1 px-1 text-[11px] text-[var(--text-secondary)]">
                    {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </time>
                </div>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={send} className="flex items-end gap-2 border-t border-[var(--border)] p-3 sm:p-4">
        <div className="flex-1">
          <Input
            aria-label={`Message ${name}`}
            placeholder="Type a message…"
            autoComplete="off"
            maxLength={MAX_LENGTH}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </div>
        <Button type="submit" aria-label="Send message" icon={<Send size={18} />} loading={sending} disabled={!draft.trim()} />
      </form>
    </>
  );
}

function NewConversationDialog({
  open,
  people,
  onClose,
  onPick,
}: {
  open: boolean;
  people: OrgUser[];
  onClose: () => void;
  onPick: (person: OrgUser) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = people.filter((p) => `${fullName(p)} ${p.email}`.toLowerCase().includes(q));
  return (
    <Dialog open={open} onClose={onClose} title="New conversation">
      <Input
        type="search"
        aria-label="Search people"
        placeholder="Search by name or e-mail"
        icon={<Search size={16} />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="mt-3 max-h-[320px] overflow-y-auto">
        {matches.length === 0 && <li className="py-8 text-center text-sm text-[var(--text-secondary)]">No matching people found.</li>}
        {matches.map((person) => (
          <li key={person.id}>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                onPick(person);
              }}
              className="ds-focus flex w-full items-center gap-3 rounded-xl p-2.5 text-left hover:bg-[var(--bg-hover)]"
            >
              <Avatar name={fullName(person)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{fullName(person)}</span>
                <span className="block truncate text-xs text-[var(--text-secondary)]">{person.email}</span>
              </span>
              <span className="text-xs text-[var(--text-secondary)]">{roleLabel(person.role)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<LoadingState lines={6} />}>
      <Messages />
    </Suspense>
  );
}
