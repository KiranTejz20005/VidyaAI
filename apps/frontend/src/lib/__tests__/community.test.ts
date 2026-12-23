import { expect, it } from 'vitest';
import { appendPage, filterPosts, isStaff, parseTags, popularTags, postTypeOptions } from '../community';

const posts = [
  { id: '1', authorId: 'me', type: 'QUESTION' as const, tags: ['Maths'] },
  { id: '2', authorId: 'other', type: 'DISCUSSION' as const, tags: ['Physics', 'Maths'] },
  { id: '3', authorId: 'other', type: 'PROJECT' as const },
];

it('offers announcements and meetings to staff only', () => {
  expect(['STUDENT', 'FACULTY', 'ORG_ADMIN', undefined].map(isStaff)).toEqual([false, true, true, false]);
  expect(postTypeOptions('STUDENT').map((o) => o.value)).toEqual(['DISCUSSION', 'QUESTION', 'PROJECT']);
  expect(postTypeOptions('TEACHER').map((o) => o.value)).toContain('ANNOUNCEMENT');
});

it('every filter really filters', () => {
  const ids = (filter: Parameters<typeof filterPosts>[1]) => filterPosts(posts, filter).map((p) => p.id);
  expect(ids({})).toEqual(['1', '2', '3']);
  expect(ids({ mine: true, userId: 'me' })).toEqual(['1']);
  expect(ids({ type: 'PROJECT' })).toEqual(['3']);
  expect(ids({ tag: 'Maths' })).toEqual(['1', '2']);
});

it('ranks the tags in use and stays inside the API tag limits', () => {
  expect(popularTags(posts)).toEqual(['Maths', 'Physics']);
  expect(parseTags(' Maths, ,Maths,Art ')).toEqual(['Maths', 'Art']);
  expect(parseTags('x'.repeat(80))[0]).toHaveLength(50);
  expect(parseTags(Array.from({ length: 30 }, (_, i) => `t${i}`).join(','))).toHaveLength(20);
});

it('does not repeat posts that arrive on two pages', () => {
  expect(appendPage([{ id: '1' }, { id: '2' }], [{ id: '2' }, { id: '3' }]).map((p) => p.id)).toEqual(['1', '2', '3']);
});
