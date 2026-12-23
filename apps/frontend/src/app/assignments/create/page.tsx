'use client';
import { NativeSelect } from '@/components/ui/native-select';


import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import { createAssignment } from '@/services/assignment.service';
import { useAssignmentStore } from '@/store/assignment.store';
import { useGenerationStore } from '@/store/generation.store';
import { useAttendanceClasses } from '@/hooks/useAttendance';
import type { QuestionType } from '@/types/assignment.types';
import { FileUploadZone } from '@/components/assignments/FileUploadZone';
import { Button, DatePicker, Input } from '@/design-system';
import { QuestionTypeRow, QuestionRow } from '@/components/assignments/QuestionConfigTable';


interface FormData {
  title: string;
  subject: string;
  dueDate: string;
  /** Empty means every class in the school. */
  classId: string;
  additionalInfo: string;
}

function parseDurationFromText(input: string): number | null {
  const text = input.toLowerCase();
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(hour|hours|hr|hrs)\b/);
  if (hourMatch) {
    const hours = Number(hourMatch[1]);
    if (Number.isFinite(hours) && hours > 0) {
      return Math.min(600, Math.max(1, Math.round(hours * 60)));
    }
  }

  const minuteMatch = text.match(/(\d+)\s*(minute|minutes|min|mins)\b/);
  if (minuteMatch) {
    const mins = Number(minuteMatch[1]);
    if (Number.isFinite(mins) && mins > 0) {
      return Math.min(600, Math.max(1, Math.round(mins)));
    }
  }
  return null;
}

function extractGradeHint(input: string): string | null {
  const text = input.toLowerCase();
  const gradeMatch =
    text.match(/\b(?:class|grade|std|standard)\s*(\d{1,2})(?:st|nd|rd|th)?\b/) ||
    text.match(/\b(\d{1,2})(?:st|nd|rd|th)\s*(?:class|grade|standard)\b/);
  if (!gradeMatch) return null;
  const gradeNum = Number(gradeMatch[1]);
  if (!Number.isFinite(gradeNum) || gradeNum < 1 || gradeNum > 12) return null;
  return `Grade ${gradeNum}`;
}

// ─── Main page ─────────────────────────────────────────────
const TOTAL_STEPS = 2;

export default function CreateAssignmentPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [files, setFiles] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { addAssignment } = useAssignmentStore();
  const { setQueued } = useGenerationStore();
  const { classes, loading: classesLoading, error: classesError } = useAttendanceClasses();

  // Basic form data
  const [formData, setFormData] = useState<FormData>({
    title: '',
    subject: '',
    dueDate: '',
    classId: '',
    additionalInfo: '',
  });

  // Question rows
  const [questionRows, setQuestionRows] = useState<QuestionRow[]>([
    { id: '1', type: 'Multiple Choice Questions', count: 4, marks: 1 },
    { id: '2', type: 'Short Questions', count: 3, marks: 2 },
    { id: '3', type: 'Diagram/Graph-Based Questions', count: 5, marks: 5 },
    { id: '4', type: 'Numerical Problems', count: 5, marks: 5 },
  ]);

  const totalQuestions = questionRows.reduce((s, r) => s + r.count, 0);
  const totalMarks = questionRows.reduce((s, r) => s + r.count * r.marks, 0);

  const addRow = () => {
    setQuestionRows((prev) => [
      ...prev,
      { id: String(Date.now()), type: 'Multiple Choice Questions', count: 4, marks: 1 },
    ]);
  };

  const updateRow = (id: string, updated: QuestionRow) => {
    setQuestionRows((prev) => prev.map((r) => (r.id === id ? updated : r)));
  };

  const removeRow = (id: string) => {
    setQuestionRows((prev) => prev.filter((r) => r.id !== id));
  };

  const progressPct = (step / TOTAL_STEPS) * 100;

  const typeMapping: Record<string, string> = {
    'Multiple Choice Questions': 'mcq',
    'Short Questions': 'short-answer',
    'Long Questions': 'long-answer',
    'Diagram/Graph-Based Questions': 'long-answer',
    'Numerical Problems': 'short-answer',
    'True / False': 'true-false',
    'Fill in the Blank': 'fill-blank',
  };

  const handleSubmit = async () => {
    if (!formData.dueDate) {
      toast.error('Please set a due date');
      return;
    }
    if (!formData.title.trim()) {
      toast.error('Please enter a title');
      return;
    }
    if (!formData.subject.trim()) {
      toast.error('Please select a subject');
      return;
    }
    if (totalQuestions < 1) {
      toast.error('Add at least one question');
      return;
    }
    if (totalMarks < 1) {
      toast.error('Total marks must be at least 1');
      return;
    }

    setIsSubmitting(true);
    try {
      const uniqueTypes = [...new Set(questionRows.map((r) => typeMapping[r.type] || r.type))] as QuestionType[];
      const typeBreakdown = questionRows.map((r) => ({
        type: typeMapping[r.type] || r.type,
        displayType: r.type,
        count: r.count,
        marksPerQuestion: r.marks,
      }));
      const inferredDuration = parseDurationFromText(formData.additionalInfo);
      const gradeHint = extractGradeHint(formData.additionalInfo);
      const durationMinutes = inferredDuration ?? 60;
      const enrichedInstructions = [
        formData.additionalInfo?.trim(),
        gradeHint ? `Target learner level: ${gradeHint}.` : '',
        `Exam duration: ${durationMinutes} minutes.`,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 2000);

      const title = formData.title.trim();
      const subject = formData.subject.trim();

      const payload = {
        title,
        subject,
        description: (formData.additionalInfo || '').slice(0, 2000),
        dueDate: formData.dueDate,
        ...(formData.classId ? { classId: formData.classId } : {}),
        duration: durationMinutes,
        totalMarks,
        questionConfig: {
          types: uniqueTypes,
          count: totalQuestions,
          difficulty: { easy: 34, medium: 33, hard: 33 },
        },
        additionalInstructions: enrichedInstructions,
        typeBreakdown: JSON.stringify(typeBreakdown),
      };

      const created = await createAssignment(payload, files);
      const { assignment } = created;
      addAssignment(assignment);
      if (created.jobRecordId && typeof created.generationSeq === 'number') {
        setQueued(created.jobRecordId, created.generationSeq, 0, Date.now());
      }
      toast.success('Assignment created! Generation started…', { duration: 4000 });
      router.push(`/assignments/${assignment.id}`);
    } catch (e: unknown) {
      setIsSubmitting(false);
      let errorMsg = 'Failed to create assignment';
      if (e instanceof Error) {
        errorMsg = e.message;
      }
      toast.error(errorMsg);
    }
  };

  return (
    <>
      <AnimatePresence>
        {isSubmitting && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-gray-50/95 backdrop-blur-sm"
            role="status"
            aria-live="polite"
            aria-label="Creating assignment"
          >
            <Loader2 size={40} className="animate-spin text-orange-500" aria-hidden="true" />
            <p style={{ marginTop: 16, fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
              Creating assignment…
            </p>
            <p style={{ marginTop: 6, fontSize: 13, color: 'var(--text-muted)' }}>
              You will be redirected to generation when ready.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Page heading (responsive structures defined in globals.css) */}
      <div className="page-header-container" style={{ marginBottom: 24, paddingBottom: 16, borderBottom: '1px solid #E5E7EB' }}>
        {/* Desktop-only Page Header */}
        <div className="desktop-page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <div className="status-dot" aria-hidden="true" />
            <h1 className="page-title">Create Assignment</h1>
          </div>
          <p className="page-subtitle">Set up a new assignment for your students.</p>
        </div>

        {/* Mobile-only Page Header */}
        <div className="mobile-page-header">
          <button 
            onClick={() => window.history.back()}
            className="mobile-header-back-btn"
            aria-label="Go back"
            style={{
              background: '#FFFFFF',
              border: '1px solid #E5E7EB',
              borderRadius: '50%',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#374151',
              flexShrink: 0
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
          </button>
          <h1 className="mobile-header-title">Create Assignment</h1>
          <div style={{ width: '32px' }} /> {/* Spacer to center the title */}
        </div>
      </div>

      {/* Segmented Progress bar (placed under headers, above card container) */}
      <div className="step-progress" role="progressbar" aria-valuenow={step} aria-valuemax={TOTAL_STEPS} style={{ marginBottom: 32 }}>
        <div className="step-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      {/* Form Card Layout */}
      <div className="create-form-layout">

        {/* ── Center: Form ── */}
        <div className="create-form-main">

          <AnimatePresence mode="wait">
            {step === 1 ? (
              <motion.div
                key="step1"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
              >
                <h2
                  style={{
                    fontSize: 16,
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    marginBottom: 4,
                  }}
                >
                  Assignment Details
                </h2>
                <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 20 }}>
                  Basic information about your assignment
                </p>

                {/* File upload */}
                <FileUploadZone
                  files={files}
                  onAdd={(newFiles) => setFiles((prev) => [...prev, ...newFiles])}
                  onRemove={(i) => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                  onRename={(i, newName) => setFiles((prev) => {
                    const newFiles = [...prev];
                    const file = newFiles[i];
                    newFiles[i] = new File([file], newName, { type: file.type });
                    return newFiles;
                  })}
                />



                {/* Question Type section */}
                <div style={{ marginBottom: 20 }}>
                  {/* Header row labels (desktop only) */}
                  <div className="question-headers">
                    <div className="header-type">Question Type</div>
                    <div style={{ width: 32 }} />
                    <div className="header-count">No. of Questions</div>
                    <div className="header-marks">Marks</div>
                  </div>

                  {questionRows.map((row) => (
                    <QuestionTypeRow
                      key={row.id}
                      row={row}
                      onChange={(updated) => updateRow(row.id, updated)}
                      onRemove={() => removeRow(row.id)}
                      isOnly={questionRows.length === 1}
                    />
                  ))}

                  {/* Add row */}
                  <button
                    type="button"
                    onClick={addRow}
                    className="add-question-type-btn"
                    aria-label="Add question type"
                  >
                    <Plus size={15} />
                    <span>Add Question</span>
                  </button>

                  {/* Totals */}
                  <div
                    style={{
                      marginTop: 14,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-end',
                      gap: 3,
                      fontSize: 13,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span>Total Questions : <strong>{totalQuestions}</strong></span>
                    <span>Total Marks : <strong>{totalMarks}</strong></span>
                  </div>
                </div>

                {/* Additional info */}
                <div className="input-group">
                  <label className="label" htmlFor="additionalInfo">
                    Additional Information <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(For better output)</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <textarea
                      id="additionalInfo"
                      value={formData.additionalInfo}
                      onChange={(e) => setFormData((d) => ({ ...d, additionalInfo: e.target.value }))}
                      rows={3}
                      placeholder="e.g. Generate a question paper for 3 hour exam duration..."
                      className="input"
                      style={{ resize: 'none' }}
                    />
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="step2"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
              >
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                  Assignment Info
                </h2>
                <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 20 }}>
                  Give your assignment a title and subject
                </p>

                <div className="input-group" style={{ marginBottom: 16 }}>
                  <label className="label" htmlFor="title">Assignment Title</label>
                  <Input
                    id="title"
                    type="text"
                    value={formData.title}
                    onChange={(e) => setFormData((d) => ({ ...d, title: e.target.value }))}
                    placeholder="e.g. Mid-term Physics Exam"
                  />
                </div>

                <div className="input-group">
                  <label className="label" htmlFor="subject">Subject</label>
                  <NativeSelect
                    id="subject"
                    value={formData.subject}
                    onChange={(e) => setFormData((d) => ({ ...d, subject: e.target.value }))}
                    className="input"
                  >
                    <option value="">Select a subject…</option>
                    {['Mathematics', 'Physics', 'Chemistry', 'Biology', 'Computer Science', 'English', 'History', 'Geography', 'Economics'].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="input-group" style={{ marginBottom: 16 }}>
                  <label className="label" htmlFor="classId">Class</label>
                  <NativeSelect
                    id="classId"
                    value={formData.classId}
                    onChange={(e) => setFormData((d) => ({ ...d, classId: e.target.value }))}
                    className="input"
                    disabled={classesLoading}
                  >
                    <option value="">All classes in the school</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </NativeSelect>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                    {classesError
                      ? 'Your classes could not be loaded, so this would go to the whole school. Reload to choose a class.'
                      : 'Only students of this class will see the assessment once it is published.'}
                  </p>
                </div>

                {/* Due Date */}
                <div className="input-group" style={{ marginBottom: 16 }}>
                  <DatePicker
                    id="dueDate"
                    label="Due Date"
                    min={format(new Date(), 'yyyy-MM-dd')}
                    value={formData.dueDate}
                    onChange={(val) => setFormData((d) => ({ ...d, dueDate: val }))}
                  />
                </div>

                {/* Review summary inline (step 2 only) */}
                <div
                  style={{
                    marginTop: 24,
                    background: 'var(--bg-page)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px 20px',
                  }}
                >
                  <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 10 }}>Summary</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, color: 'var(--text-secondary)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Total Questions</span><strong style={{ color: 'var(--text-primary)' }}>{totalQuestions}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Total Marks</span><strong style={{ color: 'var(--text-primary)' }}>{totalMarks}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Files Uploaded</span><strong style={{ color: 'var(--text-primary)' }}>{files.length}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Due Date</span><strong style={{ color: 'var(--text-primary)' }}>{formData.dueDate || '—'}</strong>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Navigation Action Footer (Outside the card, responsive aligned) */}
        <div className="create-form-footer">
          {step > 1 ? (
            <Button
              variant="secondary"
              onClick={() => setStep((s) => s - 1)}
              icon={<ChevronLeft size={15} />}
              style={{ borderRadius: 999 }}
            >
              Previous
            </Button>
          ) : (
            <div />
          )}

          {step < TOTAL_STEPS ? (
            <Button
              variant="primary"
              onClick={() => setStep((s) => s + 1)}
              style={{ borderRadius: 999 }}
            >
              Next
              <ChevronRight size={15} />
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => void handleSubmit()}
              loading={isSubmitting}
              style={{ minWidth: 120, borderRadius: 999 }}
            >
              {isSubmitting ? (
                'Creating…'
              ) : (
                <>
                  Generate
                  <ChevronRight size={15} />
                </>
              )}
            </Button>
          )}
        </div>

      </div>
    </>
  );
}

