'use client';

import { useState } from 'react';
import {
  Bot,
  Sparkles,
  BookOpen,
  Layers,
  CheckCircle2,
  Loader2,
  Eye,
  Trash2,
  Download,
  ArrowLeft,
  History,
  FileText,
  FileSignature,
  Paperclip,
} from 'lucide-react';
import { PageHeader } from '@/design-system/PageHeader';
import { Card } from '@/design-system/Card';
import { Button } from '@/design-system/Button';
import { Input } from '@/design-system/Input';
import { useConfirm } from '@/design-system/ConfirmDialog';
import toast from 'react-hot-toast';
import { useLessonPlanner, type LessonPlan } from '@/hooks/useLessonPlanner';
import { apiErrorMessage } from '@/lib/api-error';
import { MATERIAL_ACCEPT, isIndexableMaterial, uploadMaterial, waitForMaterial } from '@/lib/teacher-material';
import {
  Attachments,
  AttachmentList,
  Attachment,
  AttachmentTrigger,
  AttachmentMeta,
} from '@/components/ui/Attachments';
import { FeedbackCard } from '@/components/ui/FeedbackCard';

export default function CopilotPage() {
  const askConfirm = useConfirm();
  const {
    plans,
    loading,
    isGenerating,
    isExportingPdf,
    activePlan,
    setActivePlan,
    generatePlan,
    updatePlan,
    deletePlan,
    exportPdf,
  } = useLessonPlanner();

  // Form State
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [duration, setDuration] = useState('60');
  const [outcomes, setOutcomes] = useState('');
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [indexing, setIndexing] = useState(false);
  const busy = isGenerating || indexing;

  // UI State
  const [view, setView] = useState<'GENERATOR' | 'HISTORY' | 'EDITOR'>('GENERATOR');
  const [editMode, setEditMode] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  // Extract structured content safely
  const parseContent = (contentStr: string) => {
    try {
      return JSON.parse(contentStr);
    } catch {
      return {};
    }
  };

  const handleDeletePlan = async (plan: LessonPlan) => {
    const ok = await askConfirm({
      title: 'Delete lesson plan',
      message: `Delete "${plan.title}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) await deletePlan(plan.id);
  };

  /** Adds the attached files to the school's knowledge base, which plan generation searches. */
  const indexAttachments = async (): Promise<boolean> => {
    const files = attachments.map((a) => a.file).filter((f): f is File => f instanceof File);
    if (files.length === 0) return true;

    const unreadable = files.filter((f) => !isIndexableMaterial(f.name));
    if (unreadable.length > 0) {
      toast.error(`These files cannot be read: ${unreadable.map((f) => f.name).join(', ')}. Use PDF, Word (.docx), text or image files.`);
      return false;
    }

    setIndexing(true);
    try {
      const results = await Promise.all(
        files.map(async (file) => {
          try {
            const material = await uploadMaterial(file);
            return { name: file.name, outcome: await waitForMaterial(material.id), reason: '' };
          } catch (err) {
            return { name: file.name, outcome: 'FAILED' as const, reason: apiErrorMessage(err, '') };
          }
        }),
      );
      // Uploaded files are stored now; keeping them attached would upload them again next time.
      setAttachments((prev) => prev.filter((a) => results.some((r) => r.name === a.name && r.outcome === 'FAILED')));

      const failed = results.filter((r) => r.outcome === 'FAILED');
      const pending = results.filter((r) => r.outcome === 'PENDING');
      if (failed.length > 0) {
        toast.error(`Could not read ${failed.map((r) => (r.reason ? `${r.name} (${r.reason})` : r.name)).join(', ')}. Remove it or try another file.`);
        return false;
      }
      if (pending.length > 0) {
        return askConfirm({
          title: 'Files are still being processed',
          message: `${pending.map((r) => r.name).join(', ')} may not be used in this plan yet. Generate anyway?`,
          confirmLabel: 'Generate anyway',
        });
      }
      return true;
    } finally {
      setIndexing(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await indexAttachments())) return;
    const plan = await generatePlan(subject, topic, duration, outcomes);
    if (plan) {
      setView('EDITOR');
    }
  };

  const handleExportPdf = async () => {
    if (!activePlan || isExportingPdf) return;
    await exportPdf(activePlan.id);
  };

  const saveFieldEdit = async (field: string, value: any) => {
    if (!activePlan) return;

    const isTopLevel = ['title', 'subject', 'duration', 'objectives', 'activities', 'assessments'].includes(field);

    const updates: any = {};
    if (isTopLevel) {
      if (field === 'objectives' && Array.isArray(value)) {
        updates[field] = value.join('\n');
      } else {
        updates[field] = value;
      }
    } else {
      const currentContent = parseContent(activePlan.content);
      currentContent[field] = value;
      if (field === 'teacherNotes') {
        currentContent.notes = value;
      }
      updates.content = JSON.stringify(currentContent);
    }

    await updatePlan(activePlan.id, updates);
    setEditMode(null);
  };

  const renderSection = (title: string, field: string, data: any, icon: any, isList: boolean = true) => {
    const isEditing = editMode === field;

    const items = Array.isArray(data)
      ? data.filter(Boolean)
      : (typeof data === 'string' && data.trim() && data.toLowerCase() !== 'none' ? [data.trim()] : []);

    const startEditing = () => {
      setEditValue(isList ? (Array.isArray(data) ? data.join('\n') : String(data || '')) : String(data || ''));
      setEditMode(field);
    };

    const handleSave = () => {
      const finalValue = isList ? editValue.split('\n').map(s => s.trim()).filter(Boolean) : editValue.trim();
      saveFieldEdit(field, finalValue);
    };

    return (
      <div className="mb-8 p-6 bg-white border border-slate-200 rounded-xl hover:border-slate-300 transition-colors group">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            {icon}
            {title}
          </h3>
          {!isEditing && (
            <Button variant="outline" size="sm" onClick={startEditing} aria-label={`Edit ${title}`}>
              Edit
            </Button>
          )}
        </div>

        {isEditing ? (
          <div className="space-y-4">
            <textarea
              aria-label={title}
              value={editValue}
              onChange={e => setEditValue(e.target.value)}
              className="w-full p-4 border border-orange-200 rounded-lg text-sm bg-orange-50/10 font-sans focus:outline-none focus:ring-2 focus:ring-[#e05934]"
              rows={isList ? 6 : 4}
            />
            <div className="flex gap-2">
              <Button size="sm" variant="primary" className="bg-[#e05934] hover:bg-[#c94a2a] text-white" onClick={handleSave}>Save</Button>
              <Button size="sm" variant="outline" onClick={() => setEditMode(null)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div>
            {isList ? (
              items.length > 0 ? (
                <ul className="space-y-2.5">
                  {items.map((item: any, idx: number) => (
                    <li key={idx} className="flex items-start gap-2.5 text-slate-700 text-sm leading-relaxed">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#e05934] mt-2 shrink-0" />
                      <span>{typeof item === 'object' ? JSON.stringify(item) : String(item)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-slate-400 text-xs italic">No items defined yet.</p>
              )
            ) : (
              <p className="text-slate-700 text-sm leading-relaxed whitespace-pre-wrap">
                {typeof data === 'string' && data.trim() && data.toLowerCase() !== 'none' ? data.trim() : 'No additional details provided.'}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderHistory = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={() => setView('GENERATOR')}>
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Generator
        </Button>
        <div className="text-sm font-semibold text-slate-500">
          Total Saved Plans: {plans.length}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center p-12">
          <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
        </div>
      ) : plans.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
          <BookOpen className="w-12 h-12 text-slate-400 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-slate-700">No Lesson Plans Generated Yet</h3>
          <p className="text-slate-500 text-sm mt-1 max-w-sm mx-auto">
            Use the AI Copilot to generate your first syllabus-aligned lesson plan in seconds.
          </p>
          <Button variant="primary" className="mt-4" onClick={() => setView('GENERATOR')}>
            Create Lesson Plan
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {plans.map((p) => (
            <Card key={p.id} className="p-6 flex flex-col justify-between hover:shadow-md transition-shadow group">
              <div>
                <div className="flex justify-between items-start mb-3">
                  <span className="text-xs font-bold px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded-full border border-indigo-100">
                    {p.subject}
                  </span>
                  <span className="text-xs text-slate-400">
                    {new Date(p.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2 group-hover:text-indigo-600 transition-colors">
                  {p.title}
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Duration: {p.duration} mins • Objectives: {p.objectives ? p.objectives.split('\n').length : 0}
                </p>
              </div>

              <div className="flex items-center gap-2 border-t border-slate-100 pt-4 mt-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="flex-1 justify-center"
                  onClick={() => {
                    setActivePlan(p);
                    setView('EDITOR');
                  }}
                >
                  <Eye className="w-4 h-4 mr-2" /> Open Plan
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-red-600 hover:bg-red-50 hover:border-red-200"
                  aria-label={`Delete ${p.title}`}
                  onClick={() => handleDeletePlan(p)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );

  const renderEditor = () => {
    if (!activePlan) return null;
    const content = parseContent(activePlan.content);

    return (
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <Button variant="outline" onClick={() => setView('HISTORY')}>
            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Library
          </Button>
          <div className="flex items-center gap-3">
            <Button
              id="export-pdf-btn"
              variant="primary"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="min-w-[140px] justify-center"
            >
              {isExportingPdf ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Generating PDF…</>
              ) : (
                <><Download className="w-4 h-4 mr-2" /> Export PDF</>
              )}
            </Button>
          </div>
        </div>

        {/* Lesson Plan viewer */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 sm:p-8 md:p-12">
          {/* Header */}
          <div className="border-b-2 border-slate-800 pb-8 mb-8">
            <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
              <div>
                <h1 className="text-3xl font-extrabold text-slate-900 mb-2">{activePlan.title}</h1>
                <p className="text-lg text-slate-600 font-medium">{activePlan.subject} • {activePlan.duration} Mins</p>
              </div>
              <div className="text-sm text-slate-500 space-y-1 sm:text-right">
                <p className="font-semibold text-slate-800">VidyaAI LMS</p>
                <p>Generated: {new Date(activePlan.createdAt).toLocaleDateString()}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex gap-3">
                <span className="px-3 py-1 bg-indigo-50 text-indigo-700 rounded-full text-xs font-bold border border-indigo-100">AI Generated</span>
                <span className="px-3 py-1 bg-amber-50 text-amber-800 rounded-full text-xs font-bold border border-amber-200">Review before use</span>
              </div>
            </div>
          </div>

          {/* Sections */}
          {renderSection('Learning Objectives', 'objectives', activePlan.objectives?.split('\n') || [], <CheckCircle2 className="w-5 h-5 text-emerald-500" />)}
          {renderSection('Prerequisites', 'prerequisites', content.prerequisites, <Layers className="w-5 h-5 text-indigo-500" />)}
          {renderSection('Teaching Materials', 'materials', content.materials, <BookOpen className="w-5 h-5 text-amber-500" />)}
          {renderSection('Introduction', 'introduction', content.introduction, <Sparkles className="w-5 h-5 text-blue-500" />, false)}
          {renderSection('Core Concepts', 'coreConcepts', content.coreConcepts, <FileText className="w-5 h-5 text-purple-500" />)}
          {renderSection('Teaching Activities', 'activities', activePlan.activities, <Bot className="w-5 h-5 text-rose-500" />)}
          {renderSection('Classroom Interaction', 'interaction', content.interaction, <Sparkles className="w-5 h-5 text-cyan-500" />, false)}
          {renderSection('Practical Exercises', 'practicalExercises', content.practicalExercises, <Layers className="w-5 h-5 text-teal-500" />)}
          {renderSection('Assessment Strategy', 'assessments', activePlan.assessments, <FileSignature className="w-5 h-5 text-orange-500" />)}
          {renderSection('Homework / Assignments', 'homework', content.homework, <BookOpen className="w-5 h-5 text-slate-500" />)}
          {renderSection('Expected Outcomes', 'outcomes', content.outcomes, <CheckCircle2 className="w-5 h-5 text-emerald-600" />)}
          {renderSection('Teacher Notes', 'teacherNotes', content.teacherNotes, <FileText className="w-5 h-5 text-slate-600" />, false)}

          <FeedbackCard
            targetType="lesson_plan"
            targetId={activePlan.id}
            question="Was this lesson plan useful?"
            className="pt-2"
          />
        </div>
      </div>
    );
  };

  const renderGenerator = () => (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
      {/* Configuration Panel with Attachments */}
      <div className="lg:col-span-1">
        <Card className="p-6 lg:sticky lg:top-24 border-indigo-100 shadow-indigo-900/5">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-[#e05934] flex items-center justify-center text-white shadow-md shadow-orange-500/20">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">AI Planner</h2>
              <p className="text-xs text-slate-500 font-medium">Uses your school&apos;s uploaded materials</p>
            </div>
          </div>

          <Attachments
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            accept={MATERIAL_ACCEPT}
            disabled={busy}
          >
            <form onSubmit={handleGenerate} className="space-y-4">
              <div>
                <label htmlFor="plan-subject" className="block text-xs font-bold text-slate-700 mb-1.5">Subject</label>
                <Input
                  id="plan-subject"
                  placeholder="e.g., Computer Science, Physics"
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>

              <div>
                <label htmlFor="plan-topic" className="block text-xs font-bold text-slate-700 mb-1.5">Topic</label>
                <Input
                  id="plan-topic"
                  placeholder="e.g., Binary Search Trees, Thermodynamics"
                  value={topic}
                  onChange={e => setTopic(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>

              <div>
                <label htmlFor="plan-duration" className="block text-xs font-bold text-slate-700 mb-1.5">Duration (mins)</label>
                <Input
                  id="plan-duration"
                  min={1}
                  type="number"
                  placeholder="60"
                  value={duration}
                  onChange={e => setDuration(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="plan-outcomes" className="block text-xs font-bold text-slate-700">Outcomes / Syllabus Notes</label>
                  <AttachmentTrigger>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#e05934] hover:underline cursor-pointer">
                      <Paperclip className="w-3 h-3" /> Attach Files
                    </span>
                  </AttachmentTrigger>
                </div>
                <textarea
                  id="plan-outcomes"
                  className="w-full h-24 p-3 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-orange-500 focus:border-orange-500 bg-white shadow-xs resize-none"
                  placeholder={"What should students master?\n- Understand core principles\n- Apply concepts to problem solving"}
                  value={outcomes}
                  onChange={e => setOutcomes(e.target.value)}
                  disabled={busy}
                />
              </div>

              {/* Uploaded Attachments */}
              {attachments.length > 0 && (
                <div className="pt-1">
                  <span className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                    Attached files ({attachments.length}). They are added to your school&apos;s shared knowledge base.
                  </span>
                  <AttachmentList>
                    {attachments.map((item, idx) => (
                      <Attachment
                        key={idx}
                        attachment={item}
                        onRemove={() => setAttachments(prev => prev.filter((_, i) => i !== idx))}
                      />
                    ))}
                  </AttachmentList>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                className="w-full justify-center h-11 text-sm font-bold shadow-md shadow-orange-500/20 bg-[#e05934] hover:bg-[#c94a2a] text-white"
                disabled={busy || !subject || !topic}
              >
                {busy ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                    {indexing ? 'Reading your files…' : 'Generating…'}
                  </span>
                ) : (
                  <><Sparkles className="w-4 h-4 mr-2" /> Generate Lesson Plan</>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                className="w-full justify-center text-xs"
                onClick={() => setView('HISTORY')}
                disabled={busy}
              >
                <History className="w-3.5 h-3.5 mr-2" /> View Saved Library
              </Button>
            </form>
          </Attachments>
        </Card>
      </div>

      <div className="lg:col-span-2 space-y-6">
        {busy ? (
          <div role="status" aria-live="polite" className="flex h-full min-h-64 flex-col items-center justify-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center">
            <Loader2 className="size-8 animate-spin text-[#e05934] motion-reduce:animate-none" aria-hidden />
            <div>
              <p className="font-bold text-slate-800">
                {indexing ? 'Reading your files' : `Writing a ${duration}-minute lesson plan on ${topic}`}
              </p>
              <p className="mt-1 text-sm text-slate-500">This can take up to a minute. Please keep this page open.</p>
            </div>
          </div>
        ) : (
          <div className="h-full bg-slate-50 rounded-2xl border border-slate-200 p-8 sm:p-12 flex flex-col items-center justify-center text-center">
            <div className="w-20 h-20 bg-orange-100 text-[#e05934] rounded-2xl flex items-center justify-center mb-6 shadow-xs">
              <Sparkles className="w-9 h-9" />
            </div>
            <h2 className="text-2xl font-bold text-slate-800 mb-3">Plan a lesson with AI</h2>
            <p className="text-slate-600 max-w-lg mb-8 text-xs sm:text-sm leading-relaxed">
              Enter a subject and topic to draft a lesson plan. Attach reference notes or a syllabus and the AI can draw on them. Check the draft before you teach from it.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left max-w-lg w-full">
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                <Layers className="w-5 h-5 text-[#e05934] mb-2" />
                <h4 className="font-bold text-slate-800 text-sm">Editable sections</h4>
                <p className="text-xs text-slate-500 mt-1">Objectives, activities, exercises and assessment, each editable.</p>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                <Download className="w-5 h-5 text-[#e05934] mb-2" />
                <h4 className="font-bold text-slate-800 text-sm">PDF export</h4>
                <p className="text-xs text-slate-500 mt-1">Download the plan as an A4 document.</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6 min-h-screen">
      <PageHeader
        title="Teacher AI Copilot"
        subtitle="Generate, edit, and export structured lesson plans."
      />

      <div>
        {view === 'GENERATOR' && renderGenerator()}
        {view === 'HISTORY' && renderHistory()}
        {view === 'EDITOR' && renderEditor()}
      </div>
    </div>
  );
}
