'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MessageCircle, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import { appendPage, filterPosts, popularTags, type FeedFilter, type FeedPost } from '@/lib/community';
import { getCommunityFeed } from '@/services/community.service';
import { useAuthStore } from '@/store/auth.store';
import { NewPostModal } from '@/components/community/NewPostModal';
import { PostCard } from '@/components/community/PostCard';
import { Button, EmptyState, ErrorState, LoadingState, PageHeader } from '@/design-system';

const PAGE_SIZE = 20;

function Discussions() {
  const params = useSearchParams();
  const sharedId = params.get('post');
  const userId = useAuthStore((s) => s.user?.id);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [shared, setShared] = useState<FeedPost | null>(null);
  const [sharedError, setSharedError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FeedFilter>(() => (params.get('filter') === 'mine' ? { mine: true } : {}));
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const page = await getCommunityFeed(PAGE_SIZE);
      setPosts(page);
      setHasMore(page.length === PAGE_SIZE);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load discussions.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setShared(null);
    setSharedError(null);
    if (!sharedId) return;
    let ignore = false;
    api
      .get<{ data: FeedPost }>(`/community/posts/${encodeURIComponent(sharedId)}`)
      .then((res) => {
        if (!ignore) setShared(res.data.data);
      })
      .catch((err) => {
        if (!ignore) setSharedError(apiErrorMessage(err, 'The linked discussion could not be opened.'));
      });
    return () => {
      ignore = true;
    };
  }, [sharedId]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const page = await getCommunityFeed(PAGE_SIZE, posts[posts.length - 1]?.id);
      setPosts((prev) => appendPage(prev, page));
      setHasMore(page.length === PAGE_SIZE);
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not load older discussions'));
    } finally {
      setLoadingMore(false);
    }
  };

  const replace = (next: FeedPost) => {
    setPosts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
    setShared((prev) => (prev?.id === next.id ? next : prev));
  };
  const drop = (id: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== id));
    setShared((prev) => (prev?.id === id ? null : prev));
  };

  const filters: { label: string; value: FeedFilter }[] = [
    { label: 'All', value: {} },
    { label: 'My posts', value: { mine: true } },
    { label: 'Questions', value: { type: 'QUESTION' } },
    { label: 'Help wanted', value: { type: 'PROJECT' } },
    ...popularTags(posts).map((tag) => ({ label: `#${tag}`, value: { tag } })),
  ];
  const visible = filterPosts(posts, { ...filter, userId }).filter((p) => p.id !== shared?.id);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <PageHeader
        title="Discussions"
        subtitle="Ask questions and share ideas with your classmates."
        actions={<Button icon={<Plus size={16} />} onClick={() => setComposing(true)}>Start a discussion</Button>}
      />

      {sharedError && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{sharedError}</p>
      )}
      {shared && <PostCard key={shared.id} post={shared} userId={userId} highlighted onChange={replace} onDeleted={drop} />}

      <div role="group" aria-label="Filter discussions" className="flex flex-wrap gap-2">
        {filters.map(({ label, value }) => {
          const active = JSON.stringify(value) === JSON.stringify(filter);
          return (
            <Button key={label} size="sm" variant={active ? 'primary' : 'secondary'} aria-pressed={active} onClick={() => setFilter(value)}>
              {label}
            </Button>
          );
        })}
      </div>

      {loading ? (
        <LoadingState lines={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          {visible.map((post) => <PostCard key={post.id} post={post} userId={userId} onChange={replace} onDeleted={drop} />)}
          {posts.length === 0 ? (
            <EmptyState
              icon={<MessageCircle size={28} />}
              title="No discussions yet"
              description="Start one and your classmates can reply."
              action={() => setComposing(true)}
              actionLabel="Start a discussion"
            />
          ) : (
            visible.length === 0 && (
              <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
                {hasMore ? 'Nothing here in the discussions loaded so far.' : 'No other discussions match this filter.'}
              </p>
            )
          )}
          {hasMore && (
            <div className="text-center">
              <Button variant="secondary" loading={loadingMore} onClick={loadMore}>Load older discussions</Button>
            </div>
          )}
        </>
      )}

      <NewPostModal isOpen={composing} onClose={() => setComposing(false)} onSuccess={load} />
    </div>
  );
}

export default function DiscussionsPage() {
  return (
    <Suspense fallback={<LoadingState lines={6} />}>
      <Discussions />
    </Suspense>
  );
}
