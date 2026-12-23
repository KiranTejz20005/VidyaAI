import { describe, expect, it } from 'vitest';
import {
  buildDmId, canUseDirectMessages, dayLabel, dmRecipientId, formatRelativeTime, fullName, isNearBottom, mergePolledMessages, roleLabel, shouldScrollToLatest,
} from '../chat';

const message = (id: string, senderId = 'other') => ({ id, senderId, createdAt: '2026-05-10T10:00:00.000Z' });

describe('scrolling', () => {
  const messages = [message('1'), message('2')];
  it('leaves a reader alone who scrolled up', () => {
    expect(shouldScrollToLatest('1', messages, { nearBottom: false, userId: 'me' })).toBe(false);
  });
  it('does nothing when a poll brought no new message', () => {
    expect(shouldScrollToLatest('2', messages, { nearBottom: true, userId: 'me' })).toBe(false);
    expect(shouldScrollToLatest(null, [], { nearBottom: true })).toBe(false);
  });
  it('follows new messages at the end, own messages, and a newly opened chat', () => {
    expect(shouldScrollToLatest('1', messages, { nearBottom: true })).toBe(true);
    expect(shouldScrollToLatest('1', [message('1'), message('2', 'me')], { nearBottom: false, userId: 'me' })).toBe(true);
    expect(shouldScrollToLatest(null, messages, { nearBottom: false })).toBe(true);
  });
  it('measures the distance to the end', () => {
    expect(isNearBottom({ scrollTop: 500, clientHeight: 400, scrollHeight: 1000 })).toBe(true);
    expect(isNearBottom({ scrollTop: 100, clientHeight: 400, scrollHeight: 1000 })).toBe(false);
  });
});

it('keeps the same array when nothing changed', () => {
  const previous = [message('1')];
  expect(mergePolledMessages(previous, [message('1')])).toBe(previous);
  expect(mergePolledMessages(previous, [message('1'), message('2')])).toHaveLength(2);
});

it('builds one conversation id for both people', () => {
  expect(buildDmId('b', 'a')).toBe(buildDmId('a', 'b'));
  expect(dmRecipientId('dm_a_b', 'a')).toBe('b');
  expect(dmRecipientId('group-1', 'a')).toBeNull();
});

it('describes people without inventing details', () => {
  expect([fullName({ firstName: 'Asha', lastName: null }), fullName(null)]).toEqual(['Asha', 'Unknown member']);
  expect(['faculty', 'SUPER_ADMIN', undefined].map(roleLabel)).toEqual(['Teacher', 'Super admin', '']);
  expect(['STUDENT', 'ADMIN', 'TEACHER', 'FACULTY', undefined].map(canUseDirectMessages)).toEqual([true, true, false, false, false]);
});

it('labels times', () => {
  const now = new Date(2026, 4, 10, 9, 0);
  expect(formatRelativeTime(new Date(2026, 4, 10, 8, 55).toISOString(), now.getTime())).toBe('5m ago');
  expect(formatRelativeTime(new Date(2026, 4, 10, 6, 0).toISOString(), now.getTime())).toBe('3h ago');
  expect(formatRelativeTime(undefined)).toBe('');
  expect(dayLabel(new Date(2026, 4, 10, 0, 1).toISOString(), now)).toBe('Today');
  expect(dayLabel(new Date(2026, 4, 9, 23, 59).toISOString(), now)).toBe('Yesterday');
});
