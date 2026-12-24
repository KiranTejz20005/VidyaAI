import { useCallback, useEffect, useRef } from 'react';
import { isNearBottom, shouldScrollToLatest } from '@/lib/chat';

interface MessageLike {
  id: string;
  senderId?: string;
  createdAt: string;
}

/**
 * Keeps a message list at its end while the reader is there, and leaves it alone
 * once they scroll up. Change `conversationKey` when another conversation opens.
 */
export function useStickToBottom(messages: MessageLike[], conversationKey: string | null, userId?: string) {
  const listRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const lastSeen = useRef<{ key: string | null; id: string | null }>({ key: null, id: null });

  const onScroll = useCallback(() => {
    if (listRef.current) nearBottom.current = isNearBottom(listRef.current);
  }, []);

  useEffect(() => {
    const previousId = lastSeen.current.key === conversationKey ? lastSeen.current.id : null;
    const scroll = shouldScrollToLatest(previousId, messages, { nearBottom: nearBottom.current, userId });
    lastSeen.current = { key: conversationKey, id: messages[messages.length - 1]?.id ?? null };
    const el = listRef.current;
    if (!scroll || !el) return;
    // Only the list scrolls; scrollIntoView would drag the whole page along.
    el.scrollTop = el.scrollHeight;
    nearBottom.current = true;
  }, [messages, conversationKey, userId]);

  return { listRef, onScroll };
}
