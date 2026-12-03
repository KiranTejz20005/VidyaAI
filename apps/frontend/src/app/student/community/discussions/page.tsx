'use client';


import React, { useEffect, useState, FormEvent } from 'react';
import { api } from '@/lib/api';
import { ChevronUp, ChevronDown, MessageCircle, Share2, Bookmark, Plus, MoreVertical, Trash, Edit, CheckCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/auth.store';
import { useConfirm } from '@/design-system/ConfirmDialog';
import { Button, Input, Select, Dialog, EmptyState, LoadingState } from '@/design-system';

type Post = {
  id: string;
  title?: string;
  content: string;
  type: string;
  visibility: string;
  createdAt: string;
  likesCount?: number;
  commentsCount?: number;
  imageUrl?: string | null;
  tags?: string[];
  author?: { id: string; firstName: string; lastName: string; role?: string };
};

const TOPIC_PILLS = ['All Topics', 'Computer Science', 'Help Wanted', 'Design Systems', 'Mathematics', 'Student Life'];

const BADGE_STYLES: Record<string, { bg: string; color: string; label: string }> = {
  PROJECT:      { bg: '#eff6ff', color: '#1d4ed8', label: 'HELP WANTED' },
  ANNOUNCEMENT: { bg: '#f0fdf4', color: '#15803d', label: 'SHOWCASE' },
  DISCUSSION:   { bg: '#f5f3ff', color: '#6d28d9', label: 'DISCUSSION' },
};

function timeAgo(dateStr: string) {
  try {
    const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
    if (diff < 1) return 'just now';
    if (diff < 60) return `${diff}m ago`;
    const h = Math.floor(diff / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  } catch { return '1d ago'; }
}

function avatarSrc(firstName?: string) {
  return `https://api.dicebear.com/7.x/notionists/svg?seed=${firstName || 'Anon'}&backgroundColor=b6e3f4`;
}

const actionBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5,
  background: 'none', border: 'none', cursor: 'pointer',
  color: '#64748b', fontSize: 12, fontWeight: 700, padding: '4px 8px',
  borderRadius: 8, transition: 'background-color .15s',
};

const textareaStyle: React.CSSProperties = { borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', padding: '10px 14px', fontSize: 'var(--text-base)', color: 'var(--text-primary)', background: 'var(--bg-card)', width: '100%', boxSizing: 'border-box' as const, fontFamily: 'inherit', resize: 'vertical' as const };

function PostCard({ post, onUpdate }: { post: Post, onUpdate: () => void }) {
  const askConfirm = useConfirm();
  const { user } = useAuthStore();
  const [votes, setVotes] = useState(post.likesCount ?? 0);
  const [voted, setVoted] = useState<'up' | 'down' | null>(null);
  const [saved, setSaved] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<any[]>([]);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(post.title || '');
  const [editContent, setEditContent] = useState(post.content);
  const [submittingEdit, setSubmittingEdit] = useState(false);

  const authorName = post.author ? `${post.author.firstName} ${post.author.lastName}` : 'Anonymous Student';
  const badge = BADGE_STYLES[post.type] ?? BADGE_STYLES.DISCUSSION;
  const tags = post.tags?.length ? post.tags : ['General'];
  const isAuthor = user?.id === post.author?.id;

  const castVote = (dir: 'up' | 'down') => {
    if (voted === dir) { setVoted(null); setVotes(v => v + (dir === 'up' ? -1 : 1)); return; }
    const delta = dir === 'up' ? 1 : -1;
    const undo = voted ? (voted === 'up' ? -1 : 1) : 0;
    setVotes(v => v + delta + undo);
    setVoted(dir);
  };

  const handleShare = () => {
    navigator.clipboard.writeText(`${window.location.origin}/student/community/discussions?post=${post.id}`);
    toast.success('Link copied!');
  };

  const handleSave = async () => {
    try {
      const res = await api.post(`/community/posts/${post.id}/save`);
      setSaved(res.data?.data?.saved ?? true);
      toast.success(res.data?.data?.saved ? 'Post saved' : 'Post unsaved');
    } catch {
      toast.error('Failed to save post');
    }
  };

  const fetchComments = async () => {
    try {
      const res = await api.get(`/community/posts/${post.id}/comments`);
      if (res.data?.status === 'success') {
        setComments(res.data.data);
      }
    } catch {
      toast.error('Failed to load comments');
    }
  };

  const handleToggleComments = () => {
    if (!showComments) {
      fetchComments();
    }
    setShowComments(!showComments);
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;
    setSubmittingComment(true);
    try {
      await api.post(`/community/posts/${post.id}/comments`, { content: newComment });
      setNewComment('');
      fetchComments();
      onUpdate();
    } catch {
      toast.error('Failed to add reply');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDelete = async () => {
    if (!(await askConfirm({ message: 'Are you sure you want to delete this discussion?', danger: true }))) return;
    try {
      await api.delete(`/community/posts/${post.id}`);
      toast.success('Discussion deleted');
      onUpdate();
    } catch {
      toast.error('Failed to delete discussion');
    }
  };

  const handleClose = async () => {
    try {
      await api.put(`/community/posts/${post.id}`, { status: 'CLOSED' });
      toast.success('Discussion closed');
      onUpdate();
    } catch {
      toast.error('Failed to close discussion');
    }
  };

  const handleEdit = async () => {
    if (!editContent.trim()) return;
    setSubmittingEdit(true);
    try {
      await api.put(`/community/posts/${post.id}`, { title: editTitle, content: editContent });
      toast.success('Discussion updated');
      setIsEditing(false);
      onUpdate();
    } catch {
      toast.error('Failed to update discussion');
    } finally {
      setSubmittingEdit(false);
    }
  };

  return (
    <article style={{ display: 'flex', flexDirection: 'column', background: '#fff', borderRadius: 20, border: '1px solid #e2e8f0', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', overflow: 'hidden', marginBottom: 16 }}>
      <div style={{ display: 'flex' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: 2, padding: '20px 12px 20px 16px', borderRight: '1px solid #e2e8f0', background: '#f8fafc', minWidth: 56 }}>
          <button type="button" aria-label="Upvote" aria-pressed={voted === 'up'} onClick={() => castVote('up')} style={{ background: voted === 'up' ? '#2563eb' : 'transparent', border: `1px solid ${voted === 'up' ? '#2563eb' : '#e2e8f0'}`, borderRadius: 8, width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: voted === 'up' ? '#fff' : '#64748b', transition: 'background-color .15s, border-color .15s, color .15s' }}>
            <ChevronUp size={16} />
          </button>
          <span style={{ fontWeight: 800, fontSize: 15, color: '#0f172a', lineHeight: 1, padding: '4px 0' }}>{votes}</span>
          <button type="button" aria-label="Downvote" aria-pressed={voted === 'down'} onClick={() => castVote('down')} style={{ background: voted === 'down' ? '#64748b' : 'transparent', border: `1px solid ${voted === 'down' ? '#64748b' : '#e2e8f0'}`, borderRadius: 8, width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: voted === 'down' ? '#fff' : '#64748b', transition: 'background-color .15s, border-color .15s, color .15s' }}>
            <ChevronDown size={16} />
          </button>
        </div>
        <div style={{ flex: 1, padding: '20px 20px 16px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <img src={avatarSrc(post.author?.firstName)} alt={authorName} style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, background: '#e2e8f0' }} />
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>
                Posted by <strong style={{ color: '#0f172a', fontWeight: 700 }}>{authorName}</strong>&nbsp;·&nbsp;{timeAgo(post.createdAt)}
              </span>
              <span style={{ marginLeft: 4, background: badge.bg, color: badge.color, borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' as const }}>{badge.label}</span>
            </div>
            
            {isAuthor && (
              <div style={{ position: 'relative' }}>
                <button type="button" aria-label="Post options" aria-expanded={showOptions} onClick={() => setShowOptions(!showOptions)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: 4, borderRadius: 8 }}>
                  <MoreVertical size={16} />
                </button>
                {showOptions && (
                  <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 4, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10, minWidth: 140, overflow: 'hidden' }}>
                    <button onClick={() => { setIsEditing(true); setShowOptions(false); }} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '10px 12px', background: 'none', border: 'none', borderBottom: '1px solid #f1f5f9', cursor: 'pointer', fontSize: 13, color: '#0f172a', textAlign: 'left' }}><Edit size={14} /> Edit</button>
                    <button onClick={() => { handleClose(); setShowOptions(false); }} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '10px 12px', background: 'none', border: 'none', borderBottom: '1px solid #f1f5f9', cursor: 'pointer', fontSize: 13, color: '#0f172a', textAlign: 'left' }}><CheckCircle size={14} /> Close</button>
                    <button onClick={() => { handleDelete(); setShowOptions(false); }} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '10px 12px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: '#ef4444', textAlign: 'left' }}><Trash size={14} /> Delete</button>
                  </div>
                )}
              </div>
            )}
          </div>
          
          {isEditing ? (
            <div style={{ marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {post.title !== undefined && <Input aria-label="Title" value={editTitle} onChange={e => setEditTitle(e.target.value)} placeholder="Title" />}
              <textarea aria-label="Content" value={editContent} onChange={e => setEditContent(e.target.value)} rows={4} style={textareaStyle} placeholder="Content" />
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <Button variant="ghost" size="sm" onClick={() => setIsEditing(false)}>Cancel</Button>
                <Button size="sm" onClick={handleEdit} loading={submittingEdit} disabled={!editContent.trim()}>{submittingEdit ? 'Saving...' : 'Save'}</Button>
              </div>
            </div>
          ) : (
            <>
              {post.title && <h2 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 800, color: '#0f172a', lineHeight: 1.3 }}>{post.title}</h2>}
              <p style={{ margin: '0 0 12px', fontSize: 13, color: '#475569', fontWeight: 500, lineHeight: 1.6 }}>{post.content}</p>
            </>
          )}
          {post.imageUrl && (
            <div style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 12 }}>
              <img src={post.imageUrl} alt="post" style={{ width: '100%', display: 'block', maxHeight: 280, objectFit: 'cover' }} />
            </div>
          )}
          
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' as const, gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button type="button" style={actionBtn} onClick={handleToggleComments}><MessageCircle size={14} /><span>{post.commentsCount ?? 0} replies</span></button>
              <button type="button" style={actionBtn} onClick={handleShare}><Share2 size={14} /><span>Share</span></button>
              <button type="button" aria-pressed={saved} onClick={handleSave} style={{ ...actionBtn, color: saved ? '#2563eb' : '#64748b' }}><Bookmark size={14} fill={saved ? '#2563eb' : 'none'} /><span>Save</span></button>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' as const }}>
              {tags.map(tag => <span key={tag} style={{ background: '#eff6ff', color: '#2563eb', borderRadius: 100, padding: '3px 10px', fontSize: 11, fontWeight: 700 }}>{tag}</span>)}
            </div>
          </div>
        </div>
      </div>
      
      {showComments && (
        <div style={{ borderTop: '1px solid #e2e8f0', background: '#f8fafc', padding: '16px 20px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
            {comments.length === 0 ? (
              <p style={{ fontSize: 13, color: '#64748b', textAlign: 'center', margin: 0 }}>No replies yet. Be the first to reply!</p>
            ) : (
              comments.map(c => (
                <div key={c.id} style={{ display: 'flex', gap: 10 }}>
                  <img src={avatarSrc(c.author?.firstName)} alt="" style={{ width: 24, height: 24, borderRadius: '50%', background: '#e2e8f0', marginTop: 2 }} />
                  <div style={{ flex: 1, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '10px 14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>{c.author ? `${c.author.firstName} ${c.author.lastName}` : 'Anonymous'}</span>
                      <span style={{ fontSize: 11, color: '#94a3b8' }}>{timeAgo(c.createdAt)}</span>
                    </div>
                    <p style={{ margin: 0, fontSize: 13, color: '#475569', lineHeight: 1.5 }}>{c.content}</p>
                  </div>
                </div>
              ))
            )}
          </div>
          <form onSubmit={submitComment} style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <Input
                aria-label="Write a reply"
                value={newComment}
                onChange={e => setNewComment(e.target.value)}
                placeholder="Write a reply..."
              />
            </div>
            <Button type="submit" loading={submittingComment} disabled={!newComment.trim()}>
              Reply
            </Button>
          </form>
        </div>
      )}
    </article>
  );
}

const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 };
const labelText: React.CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' };

function CreateDiscussionModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState('DISCUSSION');
  const [tags, setTags] = useState('');
  const [vis, setVis] = useState('PUBLIC');
  const [submitting, setSub] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSub(true);
    try {
      await api.post('/community/posts', { title: title.trim() || undefined, content: body.trim(), type, visibility: vis, tags: tags.split(',').map(t => t.trim()).filter(Boolean) });
      toast.success('Discussion posted!');
      onCreated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message ?? 'Could not post discussion');
    } finally { setSub(false); }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Start a Discussion"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="create-discussion-form" loading={submitting} disabled={!body.trim()}>{submitting ? 'Posting…' : 'Post Discussion'}</Button>
        </>
      }
    >
      <form id="create-discussion-form" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Input label="Title" value={title} onChange={e => setTitle(e.target.value)} placeholder="What's on your mind?" />
        <label style={labelStyle}><span style={labelText}>Body</span><textarea value={body} onChange={e => setBody(e.target.value)} required rows={4} style={textareaStyle} placeholder="Share your question, idea, or insight…" /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Select label="Type" value={type} onChange={e => setType(e.target.value)} options={[{ value: 'DISCUSSION', label: 'Discussion' }, { value: 'PROJECT', label: 'Help Wanted' }, { value: 'ANNOUNCEMENT', label: 'Showcase' }]} />
          <Select label="Visibility" value={vis} onChange={e => setVis(e.target.value)} options={[{ value: 'PUBLIC', label: 'Public' }, { value: 'ORG_ONLY', label: 'Org Only' }]} />
        </div>
        <Input label="Tags (comma-separated)" value={tags} onChange={e => setTags(e.target.value)} placeholder="Computer Science, React" />
      </form>
    </Dialog>
  );
}

export default function DiscussionsPage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTopic, setActiveTopic] = useState('All Topics');
  const [modalOpen, setModalOpen] = useState(false);
  const [page, setPage] = useState(1);

  const fetchFeed = async () => {
    try {
      const res = await api.get('/community/posts/feed');
      if (res.data?.status === 'success') setPosts(res.data.data || []);
    } catch { toast.error('Failed to load discussions'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchFeed(); }, []);

  const filtered = posts.filter(p => {
    if (activeTopic === 'All Topics') return true;
    if (activeTopic === 'Help Wanted') return p.type === 'PROJECT';
    return true;
  });
  const displayed = filtered.slice(0, page * 10);

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', fontFamily: 'inherit', width: '100%', overflowY: 'auto' }}>
      <div style={{ width: '100%', padding: '40px 32px 80px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 28, gap: 16, flexWrap: 'wrap' as const }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: '#0f172a' }}>Discussions</h1>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#64748b', fontWeight: 500 }}>Exchange knowledge, ask for help, and collaborate with your peers.</p>
          </div>
          <Button onClick={() => setModalOpen(true)} icon={<Plus size={16} />}>
            Start a Discussion
          </Button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 8, marginBottom: 28 }}>
          {TOPIC_PILLS.map(topic => (
            <button type="button" key={topic} aria-pressed={activeTopic === topic} onClick={() => setActiveTopic(topic)} style={{ borderRadius: 100, padding: '6px 18px', fontSize: 12, fontWeight: 700, cursor: 'pointer', border: activeTopic === topic ? 'none' : '1.5px solid #e2e8f0', background: activeTopic === topic ? '#2563eb' : 'transparent', color: activeTopic === topic ? '#fff' : '#64748b', transition: 'background-color .15s, border-color .15s, color .15s' }}>{topic}</button>
          ))}
        </div>
        {loading ? (
          <LoadingState lines={6} />
        ) : displayed.length === 0 ? (
          <EmptyState icon={<MessageCircle size={28} />} title="No discussions yet" description="Be the first to start one!" action={() => setModalOpen(true)} actionLabel="Start a Discussion" />
        ) : (
          <>
            {displayed.map(post => <PostCard key={post.id} post={post} onUpdate={fetchFeed} />)}
            {displayed.length < filtered.length && (
              <div style={{ textAlign: 'center', marginTop: 8 }}>
                <Button variant="secondary" onClick={() => setPage(p => p + 1)}>Load Older Discussions</Button>
              </div>
            )}
          </>
        )}
      </div>
      {modalOpen && <CreateDiscussionModal onClose={() => setModalOpen(false)} onCreated={fetchFeed} />}
    </div>
  );
}
