'use client';

import React, { useState } from 'react';
import { Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Dialog, Input, Select } from '@/design-system';
import { useAuthStore } from '@/store/auth.store';
import { apiErrorMessage } from '@/lib/api-error';
import { parseTags, postTypeOptions } from '@/lib/community';
import { createCommunityPost, type CommunityPost, type CreateCommunityPostInput } from '@/services/community.service';

interface NewPostModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const VISIBILITY_OPTIONS = [
  { value: 'ORG_ONLY', label: 'My school only' },
  { value: 'PUBLIC', label: 'Everyone, including other schools' },
];

export function NewPostModal({ isOpen, onClose, onSuccess }: NewPostModalProps) {
  const role = useAuthStore((s) => s.user?.role);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [type, setType] = useState<CommunityPost['type']>('DISCUSSION');
  const [visibility, setVisibility] = useState<CreateCommunityPostInput['visibility']>('ORG_ONLY');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setLoading(true);
    try {
      await createCommunityPost({
        title: title.trim() || undefined,
        content: content.trim(),
        type,
        visibility,
        tags: parseTags(tags),
      });
      toast.success('Posted');
      setTitle('');
      setContent('');
      setTags('');
      setType('DISCUSSION');
      setVisibility('ORG_ONLY');
      onSuccess();
      onClose();
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not publish the post'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Start a discussion"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="new-post-form" loading={loading} disabled={!content.trim()} icon={<Send size={16} />}>
            Post
          </Button>
        </>
      }
    >
      <form id="new-post-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input label="Title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} placeholder="What's this about?" />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-post-content" className="text-sm font-semibold text-[var(--text-secondary)]">Message</label>
          <textarea
            id="new-post-content"
            value={content}
            maxLength={20000}
            onChange={(e) => setContent(e.target.value)}
            required
            rows={5}
            className="ds-focus w-full resize-y rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-card)] px-3.5 py-2.5 text-[var(--text-primary)]"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label="Type" value={type} onChange={(e) => setType(e.target.value as CommunityPost['type'])} options={postTypeOptions(role)} />
          <Select
            label="Who can see it"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as CreateCommunityPostInput['visibility'])}
            options={VISIBILITY_OPTIONS}
          />
        </div>
        <Input label="Tags (separate with commas)" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Mathematics, Exams" />
      </form>
    </Dialog>
  );
}
