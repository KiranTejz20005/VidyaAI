import React, { useState } from 'react';
import { LibraryResource, LibraryService } from '@/services/library.service';
import { FileText, Trash2, Clock, File, Eye } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Dialog, EmptyState } from '@/design-system';
import { format } from 'date-fns';

interface ResourceTableProps {
  resources: LibraryResource[];
  onRefresh: () => void;
  onEdit: (resource: LibraryResource) => void;
}

const getFileType = (resource: LibraryResource) => {
  if (resource.resourceType === 'Assignment') return 'Assignment';
  if (resource.fileUrl && resource.fileUrl.startsWith('/uploads/')) {
    const parts = resource.fileUrl.split('.');
    if (parts.length > 1) {
      return parts.pop()?.toUpperCase() || resource.resourceType;
    }
  }
  return resource.resourceType;
};

const formatBytes = (bytes?: number) => {
  if (!bytes) return 'Unknown';
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

export function ResourceTable({ resources, onRefresh, onEdit }: ResourceTableProps) {
  const [resourceToDelete, setResourceToDelete] = useState<LibraryResource | null>(null);
  
  const confirmDelete = async (id: string) => {
    try {
      await LibraryService.deleteResource(id);
      onRefresh();
      setResourceToDelete(null);
    } catch (err) {
      toast.error('Failed to delete resource');
    }
  };

  if (resources.length === 0) {
    return (
      <EmptyState
        icon={<FileText size={28} />}
        title="No resources found"
        description="Get started by uploading your first resource. You can upload documents, presentations, videos, and more."
      />
    );
  }

  return (
    <>
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-sm font-medium text-gray-500">
                <th className="px-6 py-4">Resource Name</th>
                <th className="px-6 py-4">Subject & Class</th>
                <th className="px-6 py-4">Type & Size</th>
                <th className="px-6 py-4">Uploaded</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {resources.map((resource) => (
                <tr key={resource.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <File size={20} />
                      </div>
                      <div>
                        <h4 className="font-medium text-gray-900 line-clamp-1">{resource.title}</h4>
                        {resource.description && (
                          <p className="text-xs text-gray-500 line-clamp-1 mt-0.5">{resource.description}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-1">
                      <span className="text-sm font-medium text-gray-900">{resource.subject || 'No Subject'}</span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-800 w-fit">
                        {resource.className || 'General'}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-1">
                      <span className="text-sm text-gray-900">{getFileType(resource)}</span>
                      <span className="text-xs text-gray-500">{formatBytes(resource.fileSize)}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-1">
                      <span className="text-sm text-gray-900 flex items-center gap-1">
                        <Clock size={14} className="text-gray-400" />
                        {format(new Date(resource.createdAt), 'MMM d, yyyy')}
                      </span>
                      <span className="text-xs text-gray-500">
                        By {resource.uploadedBy?.firstName} {resource.uploadedBy?.lastName}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => LibraryService.viewResource(resource)} title="View Resource" aria-label={`View ${resource.title}`} icon={<Eye size={16} />} />
                      <Button variant="ghost" size="sm" style={{ color: 'var(--error)' }} onClick={() => setResourceToDelete(resource)} title="Delete Resource" aria-label={`Delete ${resource.title}`} icon={<Trash2 size={16} />} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog
        open={!!resourceToDelete}
        onClose={() => setResourceToDelete(null)}
        title="Confirm Deletion"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResourceToDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => resourceToDelete && confirmDelete(resourceToDelete.id)}>
              Delete
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
          Are you sure you want to permanently delete <strong>{resourceToDelete?.title}</strong>?
          This action cannot be undone and will completely remove the file from your library and database.
        </p>
      </Dialog>
    </>
  );
}
