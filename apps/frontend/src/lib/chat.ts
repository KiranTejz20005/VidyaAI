/** Pure helpers shared by direct messages and group chat. */

interface MessageLike {
  id: string;
  senderId?: string;
  createdAt: string;
}

/** How close to the end (px) still counts as "reading the latest message". */
export const NEAR_BOTTOM_PX = 120;

export function isNearBottom(el: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
}

/** Follow new messages only when the reader is at the end, opened the chat, or sent the message. */
export function shouldScrollToLatest(
  previousLastId: string | null,
  messages: MessageLike[],
  { nearBottom, userId }: { nearBottom: boolean; userId?: string },
): boolean {
  const last = messages[messages.length - 1];
  if (!last || last.id === previousLastId) return false;
  return previousLastId === null || nearBottom || (!!userId && last.senderId === userId);
}

/** Keeps the previous array when a poll brought nothing new, so the list does not re-render. */
export function mergePolledMessages<T extends MessageLike>(previous: T[], next: T[]): T[] {
  const same =
    previous.length === next.length && previous.every((message, index) => message.id === next[index].id);
  return same ? previous : next;
}

export function buildDmId(a: string, b: string): string {
  return `dm_${[a, b].sort().join('_')}`;
}

export function dmRecipientId(conversationId: string, userId: string): string | null {
  if (!conversationId.startsWith('dm_')) return null;
  return conversationId.slice(3).split('_').find((id) => id !== userId) ?? null;
}

export function fullName(
  person?: { firstName?: string | null; lastName?: string | null } | null,
  fallback = 'Unknown member',
): string {
  return [person?.firstName, person?.lastName].filter(Boolean).join(' ') || fallback;
}

/** The chat API admits students and admins only, so a teacher could never read a direct message. */
export function canUseDirectMessages(role?: string | null): boolean {
  return ['STUDENT', 'ADMIN', 'ORG_ADMIN', 'SUPER_ADMIN'].includes((role ?? '').toUpperCase());
}

export function roleLabel(role?: string | null): string {
  const known: Record<string, string> = {
    STUDENT: 'Student',
    TEACHER: 'Teacher',
    FACULTY: 'Teacher',
    ADMIN: 'Admin',
    ORG_ADMIN: 'Admin',
    SUPER_ADMIN: 'Super admin',
  };
  return known[(role ?? '').toUpperCase()] ?? '';
}

export function formatRelativeTime(value: string | null | undefined, now = Date.now()): string {
  const time = value ? new Date(value).getTime() : NaN;
  if (Number.isNaN(time)) return '';
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(time).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Label for the divider above the first message of each day. */
export function dayLabel(value: string, now = new Date()): string {
  const date = new Date(value);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}
