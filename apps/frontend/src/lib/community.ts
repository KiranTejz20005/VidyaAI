import type { CommunityPost } from '@/services/community.service';
import { hasAnyRole, ROLES } from './roles';

export interface FeedPost extends CommunityPost {
  tags?: string[];
  imageUrl?: string | null;
}

/** Teachers and admins; the API rejects announcements and meetings from students. */
export function isStaff(role?: string | null): boolean {
  return hasAnyRole(role, [ROLES.TEACHER, ROLES.ADMIN]);
}

export const POST_TYPE_LABELS: Record<CommunityPost['type'], string> = {
  DISCUSSION: 'Discussion',
  QUESTION: 'Question',
  PROJECT: 'Help wanted',
  ANNOUNCEMENT: 'Announcement',
};

export function postTypeOptions(role?: string | null): { value: CommunityPost['type']; label: string }[] {
  return (Object.keys(POST_TYPE_LABELS) as CommunityPost['type'][])
    .filter((value) => value !== 'ANNOUNCEMENT' || isStaff(role))
    .map((value) => ({ value, label: POST_TYPE_LABELS[value] }));
}

/** API limits: 20 tags of 50 characters each. */
export function parseTags(input: string): string[] {
  const tags = input.split(',').map((tag) => tag.trim().slice(0, 50)).filter(Boolean);
  return [...new Set(tags)].slice(0, 20);
}

/** The most used tags in the loaded posts, so every topic filter matches something. */
export function popularTags(posts: Pick<FeedPost, 'tags'>[], max = 6): string[] {
  const counts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, max).map(([tag]) => tag);
}

export interface FeedFilter {
  mine?: boolean;
  userId?: string;
  type?: CommunityPost['type'];
  tag?: string;
}

export function filterPosts<T extends Pick<FeedPost, 'authorId' | 'type' | 'tags'>>(posts: T[], filter: FeedFilter): T[] {
  return posts.filter(
    (post) =>
      (!filter.mine || post.authorId === filter.userId) &&
      (!filter.type || post.type === filter.type) &&
      (!filter.tag || (post.tags ?? []).includes(filter.tag)),
  );
}

export function appendPage<T extends { id: string }>(posts: T[], page: T[]): T[] {
  const known = new Set(posts.map((post) => post.id));
  return [...posts, ...page.filter((post) => !known.has(post.id))];
}
