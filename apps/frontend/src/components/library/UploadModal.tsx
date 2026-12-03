'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { UploadCloud, FileText, AlertCircle } from 'lucide-react';
import { LibraryService } from '@/services/library.service';
import { cn } from '@/lib/utils';
import { Button, Input, Select, Dialog } from '@/design-system';

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const RESOURCE_TYPES = ['Document', 'PDF', 'Video', 'Presentation', 'Image', 'Archive', 'Other'];
const SUBJECTS = ['Math', 'Science', 'English', 'History', 'Computer Science', 'Art', 'General'];
const CLASSES = ['Class 9', 'Class 10', 'Class 11', 'Class 12', 'General'];

export function UploadModal({ isOpen, onClose, onSuccess }: UploadModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [resourceType, setResourceType] = useState('PDF');
  const [subject, setSubject] = useState('General');
  const [className, setClassName] = useState('General');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetForm = useCallback(() => {
    setFile(null);
    setTitle('');
    setDescription('');
    setResourceType('PDF');
    setSubject('General');
    setClassName('General');
    setError(null);
    setLoading(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  // Reset form whenever the modal opens or closes
  useEffect(() => {
    if (isOpen) {
      resetForm();
    }
  }, [isOpen, resetForm]);

  const handleClose = () => {
    if (loading) return;
    resetForm();
    onClose();
  };

  if (!isOpen) return null;

  const updateFileState = (newFile: File) => {
    setFile(newFile);
    setError(null);
    if (!title) {
      // Auto-fill title from filename without extension
      setTitle(newFile.name.replace(/\.[^/.]+$/, ''));
    }

    // Auto-detect resource type
    const extension = newFile.name.split('.').pop()?.toLowerCase() || '';
    const mimeType = newFile.type.toLowerCase();

    if (mimeType.startsWith('video/') || ['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(extension)) {
      setResourceType('Video');
    } else if (mimeType.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(extension)) {
      setResourceType('Image');
    } else if (mimeType === 'application/pdf' || extension === 'pdf') {
      setResourceType('PDF');
    } else if (mimeType.includes('presentation') || ['ppt', 'pptx', 'odp'].includes(extension)) {
      setResourceType('Presentation');
    } else if (mimeType.includes('zip') || mimeType.includes('rar') || mimeType.includes('tar') || ['zip', 'rar', 'tar', 'gz', '7z'].includes(extension)) {
      setResourceType('Archive');
    } else if (['doc', 'docx', 'txt', 'rtf', 'csv', 'xlsx', 'xls', 'odt', 'ods', 'json'].includes(extension) || mimeType.includes('word') || mimeType.includes('text/') || mimeType.includes('sheet')) {
      setResourceType('Document');
    } else {
      setResourceType('Other');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      updateFileState(e.target.files[0]);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      updateFileState(e.dataTransfer.files[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim()) {
      setError('Please select a file and enter a title');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('resourceType', resourceType);
      formData.append('subject', subject);
      formData.append('className', className);

      await LibraryService.uploadResource(formData);
      resetForm();
      onSuccess();
      onClose();
    } catch (err: any) {
      const serverError = err?.response?.data?.error || err?.message || 'Failed to upload resource';
      setError(serverError);
    } finally {
      setLoading(false);
    }
  };

  const textareaStyle: React.CSSProperties = {
    width: '100%',
    padding: '9px 14px',
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)',
    fontSize: 'var(--text-base)',
    fontFamily: 'inherit',
    color: 'var(--text-primary)',
    boxSizing: 'border-box',
    resize: 'vertical',
  };

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      title="Upload Resource"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="upload-form"
            loading={loading}
            disabled={!file || !title.trim()}
          >
            {loading ? 'Uploading...' : 'Upload Resource'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)', margin: 0 }}>
          Add learning materials, documents, or presentations to your library
        </p>

        {error && (
          <div role="alert" className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center gap-2 text-xs font-semibold">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form id="upload-form" onSubmit={handleSubmit} className="space-y-5">
          {/* Drag & Drop Upload Zone */}
          <div
            role="button"
            tabIndex={0}
            aria-label={file ? `Selected file ${file.name}. Click to choose a different file` : 'Choose a file to upload'}
            className={cn(
              'border-2 border-dashed rounded-2xl p-6 text-center transition-colors cursor-pointer',
              file
                ? 'border-orange-500/50 bg-orange-500/5'
                : 'border-neutral-300 hover:border-orange-400 hover:bg-neutral-50'
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              onChange={handleFileChange}
            />

            {file ? (
              <div className="flex flex-col items-center gap-2.5">
                <div className="size-12 rounded-2xl bg-orange-500/10 text-orange-600 flex items-center justify-center shadow-xs">
                  <FileText className="size-6" />
                </div>
                <div>
                  <p className="text-sm font-extrabold text-neutral-900">{file.name}</p>
                  <p className="text-xs font-medium text-neutral-500 mt-0.5">{(file.size / (1024 * 1024)).toFixed(2)} MB</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Change File
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2.5">
                <div className="size-12 rounded-2xl bg-neutral-100 text-neutral-500 flex items-center justify-center">
                  <UploadCloud className="size-6 text-orange-500" />
                </div>
                <div>
                  <p className="text-xs font-bold text-neutral-900">Click to upload or drag and drop</p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">PDF, DOCX, PPTX, MP4, Images or standard files (max 50MB)</p>
                </div>
              </div>
            )}
          </div>

          {/* Form Fields Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <Input
                label="Title *"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="E.g., Chapter 4 Physics Notes & Formulas"
              />
            </div>

            <Select
              label="Resource Type"
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value)}
              options={RESOURCE_TYPES.map((rt) => ({ value: rt, label: rt }))}
            />

            <Select
              label="Subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              options={SUBJECTS.map((sub) => ({ value: sub, label: sub }))}
            />

            <div className="md:col-span-2">
              <Select
                label="Class / Group"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                options={CLASSES.map((cls) => ({ value: cls, label: cls }))}
              />
            </div>

            <div className="md:col-span-2" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label htmlFor="upload-description" style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Description (Optional)
              </label>
              <textarea
                id="upload-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                style={textareaStyle}
                placeholder="Briefly describe what this resource is about..."
              />
            </div>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
