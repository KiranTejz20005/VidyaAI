'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { 
  Search,
  BookOpen,
  PlayCircle,
  ChevronRight,
  Plus,
  FileText,
  Video,
  Code,
  Network,
  ShieldCheck,
  Layers,
  Download,
  Trash2,
  X,
  Upload,
  Loader2,
  FolderOpen,
  RefreshCw,
} from 'lucide-react';
import { api } from '@/lib/api';
import { adminService } from '@/services/admin.service';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { useConfirm } from '@/design-system/ConfirmDialog';
import { Button, Dialog, EmptyState, ErrorState, Input, Select } from '@/design-system';

interface KnowledgeStats {
  totalArticles: number;
  trainingVideos: number;
  categories: { name: string; count: number }[];
  activities: {
    id: string;
    resourceName: string;
    description?: string;
    category: string;
    type: string;
    organization: string;
    organizationId?: string;
    fileUrl: string;
    fileSize: number;
    uploadedBy: string;
    lastModified: string;
  }[];
}

const CATEGORY_PILLS = [
  'All Resources',
  'Architecture',
  'Compliance & Security',
  'Integration APIs',
  'User Training',
  'Organization Flow',
  'Security Docs',
];

export default function KnowledgePage() {
  const askConfirm = useConfirm();
  const [data, setData] = useState<KnowledgeStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All Resources');
  const [isAddResourceModalOpen, setIsAddResourceModalOpen] = useState(false);
  const [isCategoriesModalOpen, setIsCategoriesModalOpen] = useState(false);

  // New Resource Form State
  const [resourceTitle, setResourceTitle] = useState('');
  const [resourceDescription, setResourceDescription] = useState('');
  const [resourceCategory, setResourceCategory] = useState('Architecture');
  const [resourceType, setResourceType] = useState('DOCUMENT');
  const [externalUrl, setExternalUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const resetResourceForm = useCallback(() => {
    setResourceTitle('');
    setResourceDescription('');
    setResourceCategory('Architecture');
    setResourceType('DOCUMENT');
    setExternalUrl('');
    setSelectedFile(null);
  }, []);

  const closeAddResourceModal = () => {
    resetResourceForm();
    setIsAddResourceModalOpen(false);
  };

  const fetchStats = useCallback(async () => {
    try {
      const response = await adminService.getKnowledgeStats();
      setData(response);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load knowledge base data');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, 15000);
    return () => clearInterval(interval);
  }, [fetchStats]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    fetchStats();
  };

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resourceTitle.trim()) {
      toast.error('Please provide a resource title');
      return;
    }
    if (!selectedFile && !externalUrl.trim()) {
      toast.error('Please upload a file or provide a valid external URL');
      return;
    }

    try {
      setIsSubmitting(true);
      const formData = new FormData();
      formData.append('title', resourceTitle.trim());
      formData.append('description', resourceDescription.trim());
      formData.append('category', resourceCategory);
      formData.append('resourceType', resourceType);
      if (externalUrl.trim()) {
        formData.append('externalUrl', externalUrl.trim());
      }
      if (selectedFile) {
        formData.append('file', selectedFile);
      }

      await api.post('/admin/knowledge/resources', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      toast.success('Resource published to knowledge repository');
      closeAddResourceModal();
      fetchStats();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || 'Failed to create resource');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteResource = async (id: string, name: string) => {
    if (!(await askConfirm({ message: `Are you sure you want to delete "${name}" from the repository?`, danger: true }))) return;
    try {
      setDeletingId(id);
      await api.delete(`/admin/knowledge/resources/${id}`);
      toast.success('Resource removed successfully');
      fetchStats();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || 'Failed to delete resource');
    } finally {
      setDeletingId(null);
    }
  };

  const { totalArticles, trainingVideos, categories, activities } = data || {
    totalArticles: 0,
    trainingVideos: 0,
    categories: [],
    activities: []
  };

  const getCategoryIcon = (name: string) => {
    const lower = name.toLowerCase();
    if (lower.includes('architecture')) return <Network className="w-4 h-4 text-blue-600" />;
    if (lower.includes('security') || lower.includes('compliance')) return <ShieldCheck className="w-4 h-4 text-emerald-600" />;
    if (lower.includes('api') || lower.includes('integration')) return <Code className="w-4 h-4 text-purple-600" />;
    if (lower.includes('training') || lower.includes('video')) return <PlayCircle className="w-4 h-4 text-amber-600" />;
    return <Layers className="w-4 h-4 text-neutral-600" />;
  };

  const getTypeStyle = (type: string) => {
    if (type === 'DOCUMENT' || type === 'PDF') return 'bg-blue-50 text-blue-700 border-blue-200';
    if (type === 'MEDIA' || type === 'VIDEO') return 'bg-amber-50 text-amber-700 border-amber-200';
    if (type === 'CODE' || type === 'JSON') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    return 'bg-neutral-100 text-neutral-700 border-neutral-200';
  };

  const getTypeIcon = (type: string) => {
    if (type === 'DOCUMENT' || type === 'PDF') return <FileText className="w-4 h-4 text-blue-600 shrink-0" />;
    if (type === 'MEDIA' || type === 'VIDEO') return <Video className="w-4 h-4 text-amber-600 shrink-0" />;
    if (type === 'CODE' || type === 'JSON') return <Code className="w-4 h-4 text-emerald-600 shrink-0" />;
    return <FileText className="w-4 h-4 text-neutral-500 shrink-0" />;
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const filteredActivities = useMemo(() => {
    return activities.filter((act) => {
      // Category filter
      let matchesCategory = true;
      if (activeCategory !== 'All Resources') {
        const cat = (act.category || '').toLowerCase();
        const active = activeCategory.toLowerCase();
        matchesCategory = cat.includes(active) || active.includes(cat);
      }

      // Search query
      let matchesSearch = true;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        matchesSearch = 
          act.resourceName.toLowerCase().includes(q) ||
          (act.description && act.description.toLowerCase().includes(q)) ||
          act.category.toLowerCase().includes(q) ||
          act.organization.toLowerCase().includes(q);
      }

      return matchesCategory && matchesSearch;
    });
  }, [activities, activeCategory, searchQuery]);

  return (
    <div className="max-w-[1600px] mx-auto text-slate-900 font-sans flex flex-col gap-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-neutral-900 tracking-tight">
            Knowledge Base
          </h1>
          <p className="text-xs md:text-sm text-neutral-500 font-medium mt-1">
            Centralized repository for system documentation, training materials, and support articles. Manage global resources shared across organizations.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleRefresh}
            className="p-2 rounded-xl bg-white border border-neutral-200/90 hover:bg-neutral-50 text-neutral-700 transition shadow-2xs"
            title="Refresh Knowledge Base"
            aria-label="Refresh knowledge base"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsAddResourceModalOpen(true)}
            icon={<Plus className="w-4 h-4" />}
          >
            Add Resource
          </Button>
        </div>
      </div>

      {/* Search and Category Filters */}
      <div className="flex flex-col gap-4">
        <div className="flex items-center bg-white border border-neutral-200/90 rounded-2xl px-4 py-1.5 shadow-2xs focus-within:ring-2 focus-within:ring-[#e05934] transition">
          <Search className="w-4 h-4 text-neutral-400 shrink-0 mr-3" />
          <input 
            type="text" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search documentation, articles, or training modules..."
            aria-label="Search knowledge base"
            className="w-full bg-transparent border-none outline-none py-2 text-xs md:text-sm text-neutral-900 placeholder:text-neutral-400 font-medium"
          />
          {searchQuery && (
            <button 
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="p-1 hover:bg-neutral-100 rounded-lg text-neutral-400 mr-2"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <Button variant="primary" size="sm" onClick={() => {}}>
            Search
          </Button>
        </div>

        {/* Category Filter Pills */}
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
          {CATEGORY_PILLS.map((pill) => {
            const isActive = activeCategory === pill;
            return (
              <button 
                key={pill} 
                onClick={() => setActiveCategory(pill)}
                className={`whitespace-nowrap px-4 py-2 rounded-xl text-xs font-bold transition border ${
                  isActive 
                    ? 'bg-neutral-900 text-white border-neutral-900 shadow-xs' 
                    : 'bg-white text-neutral-600 border-neutral-200/90 hover:bg-neutral-50 hover:text-neutral-900'
                }`}
              >
                {pill}
              </button>
            );
          })}
        </div>
      </div>

      {/* Top Grid: Real Live Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="p-6 rounded-2xl border border-neutral-200/90 bg-white shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-start mb-2">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              Live Database
            </span>
          </div>
          <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Total Articles & Docs</span>
          <div className="text-3xl font-extrabold text-neutral-900 tracking-tight mt-1">
            {isLoading ? <div className="skeleton h-9 w-24 rounded-lg" /> : totalArticles}
          </div>
          <span className="text-xs text-neutral-500 font-medium mt-1">
            {categories.length} Knowledge Categories Indexed
          </span>
        </div>

        <div className="p-6 rounded-2xl border border-neutral-200/90 bg-white shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-start mb-2">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <PlayCircle className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
              Interactive Media
            </span>
          </div>
          <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Training Videos & Tutorials</span>
          <div className="text-3xl font-extrabold text-neutral-900 tracking-tight mt-1">
            {isLoading ? <div className="skeleton h-9 w-24 rounded-lg" /> : trainingVideos}
          </div>
          <span className="text-xs text-neutral-500 font-medium mt-1">
            Multimedia Video Assets & Guides
          </span>
        </div>
      </div>

      {/* Main Grid: Equal Stretched Height with Static Bottom Anchored Footer */}
      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] items-stretch gap-6">
        {/* Browse Categories Sidebar */}
        <div className="rounded-2xl border border-neutral-200/90 bg-white shadow-xs p-6 flex flex-col justify-between h-full min-h-[460px]">
          <div>
            <div className="flex justify-between items-center mb-5 pb-3 border-b border-neutral-100">
              <h3 className="text-sm font-bold text-neutral-900">Browse Categories</h3>
              <FolderOpen className="w-4 h-4 text-neutral-400" />
            </div>

            <div className="flex flex-col gap-3">
              {isLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4].map(i => <div key={i} className="skeleton h-12 rounded-xl" />)}
                </div>
              ) : categories.length === 0 ? (
                <div className="text-xs text-neutral-400 py-6 text-center">No categories yet</div>
              ) : (
                categories.map((cat, idx) => {
                  const isSelected = activeCategory.toLowerCase() === cat.name.toLowerCase();
                  return (
                    <div 
                      key={idx} 
                      onClick={() => setActiveCategory(cat.name)}
                      className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition border ${
                        isSelected 
                          ? 'bg-neutral-900 text-white border-neutral-900 shadow-xs' 
                          : 'bg-neutral-50 hover:bg-neutral-100 border-neutral-200/60 text-neutral-900'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isSelected ? 'bg-neutral-800 text-white' : 'bg-white text-neutral-700 shadow-2xs'}`}>
                          {getCategoryIcon(cat.name)}
                        </div>
                        <div>
                          <div className="text-xs font-bold">{cat.name}</div>
                          <div className={`text-[11px] ${isSelected ? 'text-neutral-300' : 'text-neutral-500'}`}>
                            {cat.count} {cat.count === 1 ? 'Resource' : 'Resources'}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className={`w-4 h-4 ${isSelected ? 'text-neutral-300' : 'text-neutral-400'}`} />
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="pt-4 mt-auto border-t border-neutral-100">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => setIsCategoriesModalOpen(true)}
            >
              View All Categories
            </Button>
          </div>
        </div>

        {/* Recent Repository Activity: Table with Static Anchored Footer */}
        <div className="rounded-2xl border border-neutral-200/90 bg-white shadow-xs overflow-hidden flex flex-col justify-between h-full min-h-[460px]">
          {/* Card Header */}
          <div className="p-5 flex justify-between items-center border-b border-neutral-100 bg-neutral-50/50">
            <div>
              <h3 className="text-sm font-bold text-neutral-900">Recent Repository Activity</h3>
              <p className="text-[11px] text-neutral-500 font-medium mt-0.5">
                Live database resources, handouts, whitepapers, and guides
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddResourceModalOpen(true)}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Add Resource
            </Button>
          </div>

          {/* Table Container (flex-1 so table fills space and footer stays static at the bottom) */}
          <div className="flex-1 overflow-x-auto flex flex-col">
            {isLoading ? (
              <div className="p-6 space-y-3 flex-1">
                {[1, 2, 3, 4, 5].map(i => <div key={i} className="skeleton h-12 rounded-xl" />)}
              </div>
            ) : error && !data ? (
              <ErrorState message={error} onRetry={handleRefresh} />
            ) : filteredActivities.length === 0 ? (
              <EmptyState
                icon={<FileText className="w-10 h-10 text-neutral-300" />}
                title="No Resources Found"
                description={
                  searchQuery
                    ? `No resources matching "${searchQuery}" in ${activeCategory}.`
                    : `No items in ${activeCategory}. Click "+ Add Resource" to upload materials.`
                }
              />
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-100 bg-neutral-50/50 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                    <th className="py-3.5 px-6">Resource Name</th>
                    <th className="py-3.5 px-4">Type</th>
                    <th className="py-3.5 px-4">Organization</th>
                    <th className="py-3.5 px-4">Last Modified</th>
                    <th className="py-3.5 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {filteredActivities.map((act) => {
                    const typeStyle = getTypeStyle(act.type);
                    return (
                      <tr key={act.id} className="hover:bg-neutral-50/60 transition-colors">
                        <td className="py-3.5 px-6">
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5">{getTypeIcon(act.type)}</div>
                            <div>
                              <div className="font-bold text-neutral-900 text-xs">
                                {act.resourceName}
                              </div>
                              <div className="text-neutral-500 text-[11px] font-medium flex items-center gap-2 mt-0.5">
                                <span>{act.category}</span>
                                {act.fileSize > 0 && (
                                  <>
                                    <span>•</span>
                                    <span>{formatFileSize(act.fileSize)}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${typeStyle}`}>
                            {act.type}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-neutral-600 font-medium">
                          {act.organization}
                        </td>
                        <td className="py-3.5 px-4 text-neutral-500 font-medium">
                          {act.lastModified ? format(new Date(act.lastModified), 'dd MMM yyyy') : 'Recently'}
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {act.fileUrl && (
                              <a
                                href={act.fileUrl.startsWith('http') ? act.fileUrl : act.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-600 hover:text-neutral-900 transition"
                                title="Open or Download Resource"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              onClick={() => handleDeleteResource(act.id, act.resourceName)}
                              disabled={deletingId === act.id}
                              className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 transition disabled:opacity-50"
                              title="Delete Resource"
                              aria-label={`Delete ${act.resourceName}`}
                            >
                              {deletingId === act.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Static Anchored Bottom Footer */}
          <div className="p-4 text-center border-t border-neutral-100 bg-neutral-50/60 mt-auto">
            <Button variant="ghost" size="sm" onClick={() => router.push('/super-admin/system-health')}>
              See full activity log
            </Button>
          </div>
        </div>
      </div>

      {/* View All Categories Modal */}
      <Dialog
        open={isCategoriesModalOpen}
        onClose={() => setIsCategoriesModalOpen(false)}
        title="All Knowledge Categories"
        size="sm"
        footer={
          <Button variant="primary" size="sm" onClick={() => setIsCategoriesModalOpen(false)}>
            Close
          </Button>
        }
      >
        <p className="text-xs text-neutral-500 -mt-2 mb-4">Browse all categories in the central repository</p>
        <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
          {categories.map((cat, idx) => (
            <div 
              key={idx} 
              onClick={() => {
                setActiveCategory(cat.name);
                setIsCategoriesModalOpen(false);
              }}
              className="flex items-center justify-between p-3 rounded-xl border border-neutral-100 hover:bg-neutral-50 cursor-pointer transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-neutral-100 flex items-center justify-center">
                  {getCategoryIcon(cat.name)}
                </div>
                <span className="text-xs font-bold text-neutral-900">{cat.name}</span>
              </div>
              <span className="text-xs font-semibold text-neutral-500 bg-neutral-100 px-2.5 py-0.5 rounded-full">
                {cat.count}
              </span>
            </div>
          ))}
        </div>
      </Dialog>

      {/* Add Resource Modal */}
      <Dialog
        open={isAddResourceModalOpen}
        onClose={closeAddResourceModal}
        title="Add New Knowledge Resource"
      >
        <p className="text-xs text-neutral-500 -mt-2 mb-4">Upload a document to blob storage or link external materials</p>
        <form onSubmit={handleCreateResource} className="space-y-4">
          <Input
            label="Resource Title *"
            type="text"
            value={resourceTitle}
            onChange={(e) => setResourceTitle(e.target.value)}
            placeholder="e.g. Q3 Security & Audit Guidelines"
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Category *"
              value={resourceCategory}
              onChange={(e) => setResourceCategory(e.target.value)}
              options={[
                { value: 'Architecture', label: 'Architecture' },
                { value: 'Compliance & Security', label: 'Compliance & Security' },
                { value: 'Integration APIs', label: 'Integration APIs' },
                { value: 'User Training', label: 'User Training' },
                { value: 'Organization Flow', label: 'Organization Flow' },
                { value: 'Security Docs', label: 'Security Docs' },
                { value: 'System Admin', label: 'System Admin' },
              ]}
            />

            <Select
              label="Resource Type"
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value)}
              options={[
                { value: 'DOCUMENT', label: 'Document (PDF / Text)' },
                { value: 'MEDIA', label: 'Media / Video' },
                { value: 'CODE', label: 'Code / JSON / API' },
                { value: 'GUIDELINE', label: 'Policy / Guideline' },
              ]}
            />
          </div>

          <div>
            <label htmlFor="resource-description" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Description / Overview
            </label>
            <textarea
              id="resource-description"
              value={resourceDescription}
              onChange={(e) => setResourceDescription(e.target.value)}
              placeholder="Summary of document purpose and guidelines..."
              rows={2}
              className="w-full px-3.5 py-2 bg-neutral-50 border border-neutral-200/90 rounded-xl text-xs font-medium text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#e05934] transition resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1.5">
              Upload File (Stored in Blob Storage)
            </label>
            <div className="border border-dashed border-neutral-300 rounded-xl p-4 bg-neutral-50/50 hover:bg-neutral-50 text-center flex flex-col items-center justify-center cursor-pointer relative">
              <input 
                type="file"
                aria-label="Upload resource file"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    setSelectedFile(e.target.files[0]);
                  }
                }}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <Upload className="w-5 h-5 text-neutral-400 mb-1.5" />
              <span className="text-xs font-bold text-neutral-700">
                {selectedFile ? selectedFile.name : 'Click or drop file to upload'}
              </span>
              <span className="text-[11px] text-neutral-400 mt-0.5">
                {selectedFile ? `${formatFileSize(selectedFile.size)} • Ready to store` : 'PDF, DOCX, MP4, JSON, TXT up to 50MB'}
              </span>
            </div>
          </div>

          <Input
            label="Or External Link URL"
            type="url"
            value={externalUrl}
            onChange={(e) => setExternalUrl(e.target.value)}
            placeholder="https://docs.example.com/spec or https://youtube.com/..."
          />

          <div className="flex gap-2 justify-end pt-3 border-t border-neutral-100">
            <Button variant="secondary" size="sm" onClick={closeAddResourceModal}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={isSubmitting}>
              {isSubmitting ? 'Saving...' : 'Save Resource'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
