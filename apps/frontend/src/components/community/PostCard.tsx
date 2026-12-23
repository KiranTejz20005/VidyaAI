'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Heart, MessageCircle, Pencil, Share2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import { formatRelativeTime, fullName } from '@/lib/chat';
import { POST_TYPE_LABELS, type FeedPost } from '@/lib/community';
import { addPostComment, getPostComments, type CommunityComment } from '@/services/community.service';
import { Avatar, Badge, Button, Card, Input, LoadingState, useConfirm } from '@/design-system';

interface PostCardProps {
  post: FeedPost;
  userId?: string;
  /** Opened through a shared link: scrolled into view with its replies shown. */
  highlighted?: boolean;
  onChange: (post: FeedPost) => void;
  onDeleted: (id: string) => void;
}

export function PostCard({ post, userId, highlighted = false, onChange, onDeleted }: PostCardProps) {
  const askConfirm = useConfirm();
  const ref = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState(false);
  const [showComments, setShowComments] = useState(highlighted);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(post.title ?? '');
  const [content, setContent] = useState(post.content);
  const [saving, setSaving] = useState(false);

  const author = fullName(post.author);
  const isAuthor = !!userId && userId === post.authorId;

  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ block: 'center' });
  }, [highlighted]);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/student/community/discussions?post=${post.id}`);
      toast.success('Link copied');
    } catch {
      toast.error('Your browser did not allow copying the link');
    }
  };

  const toggleSaved = async () => {
    try {
      const res = await api.post<{ data: { saved: boolean } }>(`/community/posts/${post.id}/save`);
      setSaved(res.data.data.saved);
      toast.success(res.data.data.saved ? 'Post saved' : 'Post removed from saved');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not save the post'));
    }
  };

  const remove = async () => {
    const ok = await askConfirm({
      title: 'Delete discussion',
      message: 'Delete this discussion and its replies? This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/community/posts/${post.id}`);
      toast.success('Discussion deleted');
      onDeleted(post.id);
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not delete the discussion'));
    }
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSaving(true);
    try {
      const changes = { title: title.trim(), content: content.trim() };
      await api.put(`/community/posts/${post.id}`, changes);
      onChange({ ...post, ...changes });
      setEditing(false);
      toast.success('Discussion updated');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not update the discussion'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={ref}>
      <Card style={highlighted ? { borderColor: 'var(--border-focus)' } : undefined}>
        <div className="flex flex-wrap items-center gap-2">
          <Avatar name={author} size="sm" />
          <span className="text-sm font-semibold text-[var(--text-primary)]">{author}</span>
          <time dateTime={post.createdAt} className="text-xs text-[var(--text-secondary)]">{formatRelativeTime(post.createdAt)}</time>
          <Badge variant="info">{POST_TYPE_LABELS[post.type] ?? 'Discussion'}</Badge>
          {isAuthor && !editing && (
            <div className="ml-auto flex">
              <Button variant="ghost" size="sm" aria-label="Edit discussion" icon={<Pencil size={15} />} onClick={() => setEditing(true)} />
              <Button variant="ghost" size="sm" aria-label="Delete discussion" icon={<Trash2 size={15} />} onClick={remove} />
            </div>
          )}
        </div>

        {editing ? (
          <form onSubmit={saveEdit} className="mt-3 flex flex-col gap-3">
            <Input label="Title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
            <textarea
              aria-label="Message"
              value={content}
              maxLength={20000}
              onChange={(e) => setContent(e.target.value)}
              rows={4}
              className="ds-focus w-full resize-y rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-card)] px-3.5 py-2.5 text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setTitle(post.title ?? '');
                  setContent(post.content);
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={saving} disabled={!content.trim()}>Save</Button>
            </div>
          </form>
        ) : (
          <div className="mt-3">
            {post.title && <h2 className="mb-1 break-words text-base font-bold text-[var(--text-primary)]">{post.title}</h2>}
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--text-secondary)]">{post.content}</p>
            {post.imageUrl && <img src={post.imageUrl} alt="Attached to this post" className="mt-3 max-h-72 w-full rounded-xl object-cover" />}
          </div>
        )}

        {!!post.tags?.length && (
          <ul aria-label="Tags" className="mt-3 flex flex-wrap gap-1.5">
            {post.tags.map((tag) => <li key={tag}><Badge>{tag}</Badge></li>)}
          </ul>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-[var(--border)] pt-2">
          <Button variant="ghost" size="sm" aria-expanded={showComments} icon={<MessageCircle size={14} />} onClick={() => setShowComments((v) => !v)}>
            {`${post.commentsCount ?? 0} ${post.commentsCount === 1 ? 'reply' : 'replies'}`}
          </Button>
          <Button variant="ghost" size="sm" icon={<Share2 size={14} />} onClick={share}>Copy link</Button>
          <Button variant="ghost" size="sm" icon={<Bookmark size={14} fill={saved ? 'currentColor' : 'none'} />} onClick={toggleSaved}>
            {saved ? 'Saved' : 'Save'}
          </Button>
          {post.likesCount > 0 && (
            <span className="ml-auto flex items-center gap-1 text-xs text-[var(--text-secondary)]">
              <Heart size={13} aria-hidden /> {post.likesCount} {post.likesCount === 1 ? 'like' : 'likes'}
            </span>
          )}
        </div>

        {showComments && (
          <Replies postId={post.id} onCount={(commentsCount) => onChange({ ...post, commentsCount })} />
        )}
      </Card>
    </div>
  );
}

function Replies({ postId, onCount }: { postId: string; onCount: (count: number) => void }) {
  const [comments, setComments] = useState<CommunityComment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setComments(await getPostComments(postId));
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the replies.'));
    }
  }, [postId]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !comments || sending) return;
    setSending(true);
    try {
      const next = [...comments, await addPostComment(postId, draft.trim())];
      setComments(next);
      onCount(next.length);
      setDraft('');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not add your reply'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl bg-[var(--bg-hover)] p-3 sm:p-4">
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          {error}
          <Button size="sm" variant="secondary" onClick={load}>Try again</Button>
        </div>
      ) : !comments ? (
        <LoadingState lines={2} />
      ) : comments.length === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]">No replies yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {comments.map((comment) => {
            const name = fullName(comment.author);
            return (
              <li key={comment.id} className="flex gap-2.5">
                <Avatar name={name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-[var(--text-secondary)]">
                    <strong className="text-[var(--text-primary)]">{name}</strong> · {formatRelativeTime(comment.createdAt)}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-[var(--text-primary)]">{comment.content}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <div className="flex-1">
          <Input aria-label="Write a reply" placeholder="Write a reply…" maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </div>
        <Button type="submit" loading={sending} disabled={!draft.trim() || !comments}>Reply</Button>
      </form>
    </div>
  );
}
