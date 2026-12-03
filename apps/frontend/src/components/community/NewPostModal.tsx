'use client';

import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { Button, Input, Dialog } from '@/design-system';
import { apiClient } from '@/services/api.client';
import toast from 'react-hot-toast';

interface NewPostModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function NewPostModal({ isOpen, onClose, onSuccess }: NewPostModalProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [type, setType] = useState<'DISCUSSION' | 'ANNOUNCEMENT'>('DISCUSSION');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;

    setLoading(true);
    try {
      await apiClient.post('/community/posts', {
        title,
        content,
        type,
      });
      toast.success('Post created successfully!');
      setTitle('');
      setContent('');
      setType('DISCUSSION');
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error.message || 'Failed to create post');
    } finally {
      setLoading(false);
    }
  };

  const typeBtn = (active: boolean, accent: string, bg: string, fg: string): React.CSSProperties => ({
    flex: 1,
    padding: '12px',
    minHeight: 'var(--hit-min)',
    borderRadius: 'var(--radius-md)',
    border: `2px solid ${active ? accent : 'var(--border)'}`,
    background: active ? bg : 'var(--bg-card)',
    color: active ? fg : 'var(--text-secondary)',
    fontWeight: 700,
    fontFamily: 'inherit',
    cursor: 'pointer',
    transition: 'background-color 0.2s, border-color 0.2s, color 0.2s',
  });

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Create a Post"
      footer={
        <Button
          type="submit"
          form="new-post-form"
          loading={loading}
          disabled={!title.trim() || !content.trim()}
          icon={loading ? undefined : <Send size={16} />}
        >
          {loading ? 'Posting...' : 'Post'}
        </Button>
      }
    >
      <form id="new-post-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div>
          <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Post Type</span>
          <div role="radiogroup" aria-label="Post type" style={{ display: 'flex', gap: '12px' }}>
            <button
              type="button"
              role="radio"
              aria-checked={type === 'DISCUSSION'}
              onClick={() => setType('DISCUSSION')}
              style={typeBtn(type === 'DISCUSSION', '#3B82F6', '#EFF6FF', '#1D4ED8')}
            >
              Discussion
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={type === 'ANNOUNCEMENT'}
              onClick={() => setType('ANNOUNCEMENT')}
              style={typeBtn(type === 'ANNOUNCEMENT', '#F59E0B', '#FFFBEB', '#B45309')}
            >
              Announcement
            </button>
          </div>
        </div>

        <Input
          label="Title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What's this about?"
          required
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="new-post-content" style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' }}>Content</label>
          <textarea
            id="new-post-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write your post here..."
            required
            rows={5}
            style={{
              width: '100%',
              padding: '9px 14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--bg-card)',
              color: 'var(--text-primary)',
              fontSize: 'var(--text-base)',
              fontFamily: 'inherit',
              resize: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </form>
    </Dialog>
  );
}
