'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MessageSquare, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import { formatRelativeTime } from '@/lib/chat';
import type { FeedPost } from '@/lib/community';
import { getCommunityFeed } from '@/services/community.service';
import { NewPostModal } from '@/components/community/NewPostModal';
import { Avatar, Button, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '@/design-system';

interface Contributor {
  id: string;
  firstName: string;
  lastName: string;
  avatar?: string;
  subject?: string;
  karma: number;
}

interface Group {
  id: string;
  name: string;
  memberCount: number;
  isMember: boolean;
}

interface CommunityHome {
  posts: FeedPost[];
  contributors: Contributor[];
  groups: Group[];
}

const sectionTitle = 'text-base font-semibold text-[var(--text-primary)]';
const sectionLink = 'ds-focus rounded text-sm font-semibold text-[var(--text-primary)] underline underline-offset-4';

export default function CommunityDashboard() {
  const router = useRouter();
  const [data, setData] = useState<CommunityHome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [posts, contributors, groups] = await Promise.all([
        getCommunityFeed(20),
        api.get<{ data: Contributor[] }>('/community/users/top'),
        api.get<{ data: Group[] }>('/community/groups'),
      ]);
      setData({ posts, contributors: contributors.data.data ?? [], groups: groups.data.data ?? [] });
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the community.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <LoadingState lines={8} />;

  const announcements = data.posts.filter((p) => p.type === 'ANNOUNCEMENT').slice(0, 3);
  const discussions = data.posts.filter((p) => p.type !== 'ANNOUNCEMENT').slice(0, 10);
  // The leaderboard also lists people who have not posted anything yet.
  const contributors = data.contributors.filter((person) => person.karma > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Community"
        subtitle="Discussions, study groups and announcements from your school."
        actions={
          <>
            <Button variant="secondary" onClick={() => router.push('/student/community/discussions?filter=mine')}>My posts</Button>
            <Button icon={<Plus size={16} />} onClick={() => setComposing(true)}>Start a discussion</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          {announcements.length > 0 && (
            <Card>
              <h2 className={sectionTitle}>Announcements</h2>
              <ul className="mt-3 flex flex-col gap-3">
                {announcements.map((post) => (
                  <li key={post.id} className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <p className="text-sm font-semibold text-neutral-900">{post.title || 'Announcement'}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-neutral-800">{post.content}</p>
                    <p className="mt-2 text-xs text-neutral-600">{formatRelativeTime(post.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <div className="flex items-center justify-between gap-3">
              <h2 className={sectionTitle}>Recent discussions</h2>
              <Link href="/student/community/discussions" className={sectionLink}>See all</Link>
            </div>
            {discussions.length === 0 ? (
              <EmptyState
                icon={<MessageSquare size={28} />}
                title="No discussions yet"
                description="Start one and your classmates can reply."
                action={() => setComposing(true)}
                actionLabel="Start a discussion"
              />
            ) : (
              <ul className="mt-2 divide-y divide-[var(--border)]">
                {discussions.map((post) => {
                  const author = `${post.author.firstName} ${post.author.lastName}`;
                  return (
                    <li key={post.id}>
                      <Link href={`/student/community/discussions?post=${post.id}`} className="ds-focus flex gap-3 rounded-xl px-2 py-4 hover:bg-[var(--bg-hover)]">
                        <Avatar name={author} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
                            {post.title || post.content.split('\n')[0]}
                          </span>
                          <span className="mt-0.5 line-clamp-2 text-sm text-[var(--text-secondary)]">{post.content}</span>
                          <span className="mt-1 block text-xs text-[var(--text-secondary)]">
                            {author} · {formatRelativeTime(post.createdAt)} · {post.commentsCount} {post.commentsCount === 1 ? 'reply' : 'replies'}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <h2 className={sectionTitle}>Top contributors</h2>
            {contributors.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--text-secondary)]">Nobody has earned points yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-3">
                {contributors.slice(0, 5).map((person) => {
                  const name = `${person.firstName} ${person.lastName}`;
                  return (
                    <li key={person.id} className="flex items-center gap-3">
                      <Avatar name={name} imageUrl={person.avatar} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{name}</span>
                        {person.subject && <span className="block truncate text-xs text-[var(--text-secondary)]">{person.subject}</span>}
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-[var(--text-secondary)]">{person.karma} pts</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <div className="flex items-center justify-between gap-3">
              <h2 className={sectionTitle}>Study groups</h2>
              <Link href="/student/community/groups" className={sectionLink}>See all</Link>
            </div>
            {data.groups.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--text-secondary)]">No study groups yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2">
                {data.groups.slice(0, 3).map((group) => (
                  <li key={group.id}>
                    <Link
                      href={group.isMember ? `/student/community/groups/${group.id}` : '/student/community/groups'}
                      className="ds-focus flex min-h-11 items-center justify-between gap-3 rounded-xl border border-[var(--border)] px-3 py-2 hover:bg-[var(--bg-hover)]"
                    >
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{group.name}</span>
                      <span className="shrink-0 text-xs text-[var(--text-secondary)]">
                        {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <NewPostModal isOpen={composing} onClose={() => setComposing(false)} onSuccess={load} />
    </div>
  );
}
