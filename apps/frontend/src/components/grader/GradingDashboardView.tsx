'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ChevronUp,
  Sparkles,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Layers,
  FileText,
  Eye,
  Edit3,
  Search,
  BookOpen,
} from 'lucide-react';
import { Dialog } from '@/design-system';
import type { AssessmentData, QuestionItem } from './graderTypes';
import { HandwrittenSheetRenderer, marksLabel } from './HandwrittenSheetRenderer';
import { MarkEditor } from './MarkEditor';

interface DashboardViewProps {
  assessment: AssessmentData;
  /** Saves one question's mark on the server and then updates `assessment`. */
  onSaveMark: (question: QuestionItem, marks: number) => Promise<void>;
  onBack: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ assessment, onSaveMark, onBack }) => {
  const [saving, setSaving] = useState(false);
  const canEdit = !assessment.isPublished && assessment.questions.some((q) => q.criterionId);

  const saveMark = async (question: QuestionItem, marks: number) => {
    setSaving(true);
    try {
      await onSaveMark(question, marks);
    } finally {
      setSaving(false);
    }
  };

  // Currently selected / expanded question ID
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(assessment.questions[0]?.id || 'q1');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set([assessment.questions[0]?.id || 'q1']));
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [highlightEnabled, setHighlightEnabled] = useState<boolean>(true);
  const [filterMode, setFilterMode] = useState<'all' | 'answered' | 'partial' | 'incorrect' | 'unanswered'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const selectedCardRef = useRef<HTMLDivElement>(null);

  // Sync selected question whenever assessment changes
  useEffect(() => {
    if (assessment.questions.length > 0) {
      const firstQ = assessment.questions[0];
      setSelectedQuestionId(firstQ.id);
      setExpandedIds(new Set([firstQ.id]));
      if (firstQ.answerRegion?.page) {
        setCurrentPage(firstQ.answerRegion.page);
      } else {
        setCurrentPage(1);
      }
    }
  }, [assessment.submissionId]);

  // Auto-scroll question list into view on the left whenever selectedQuestionId changes
  useEffect(() => {
    if (selectedQuestionId && selectedCardRef.current) {
      selectedCardRef.current.scrollIntoView({
        block: 'nearest',
      });
    }
  }, [selectedQuestionId]);

  // Auto-switch right page when selected question changes
  const handleSelectQuestion = (qId: string) => {
    setSelectedQuestionId(qId);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.add(qId);
      return next;
    });

    const question = assessment.questions.find((q) => q.id === qId);
    if (question?.answerRegion?.page) {
      setCurrentPage(question.answerRegion.page);
    }
  };

  const handleToggleExpand = (qId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) {
        next.delete(qId);
      } else {
        next.add(qId);
      }
      return next;
    });
    setSelectedQuestionId(qId);

    const question = assessment.questions.find((q) => q.id === qId);
    if (question?.answerRegion?.page) {
      setCurrentPage(question.answerRegion.page);
    }
  };

  // Filtered list of questions
  const filteredQuestions = assessment.questions.filter((q) => {
    if (filterMode === 'answered' && q.status !== 'answered') return false;
    if (filterMode === 'partial' && q.status !== 'partial') return false;
    if (filterMode === 'incorrect' && q.status !== 'incorrect') return false;
    if (filterMode === 'unanswered' && q.status !== 'unanswered') return false;
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const matchNum = q.number.toLowerCase().includes(query);
      const matchText = q.text.toLowerCase().includes(query);
      const matchAi = q.aiFeedback.toLowerCase().includes(query);
      return matchNum || matchText || matchAi;
    }
    return true;
  });

  const allQuestionsExpanded =
    filteredQuestions.length > 0 &&
    filteredQuestions.every((question) => expandedIds.has(question.id));

  const handleExpandAll = () => {
    setExpandedIds(new Set(filteredQuestions.map((q) => q.id)));
  };

  const handleCollapseAll = () => {
    setExpandedIds(new Set());
  };

  const handleOpenReport = () => {
    setShowReportModal(true);
  };

  const scorePercentage = assessment.totalMarks > 0 ? Math.round((assessment.score / assessment.totalMarks) * 100) : 0;
  const answeredCount = assessment.questions.filter((q) => q.status === 'answered').length;
  const partialCount = assessment.questions.filter((q) => q.status === 'partial').length;
  const incorrectCount = assessment.questions.filter((q) => q.status === 'incorrect').length;
  const unansweredCount = assessment.questions.filter((q) => q.status === 'unanswered').length;
  const unmarkedCount = assessment.questions.filter((q) => q.status === 'unmatched').length;

  return (
    <div
      id="assessment-dashboard-view"
      className="flex-1 flex flex-col xl:h-[calc(100dvh-5rem)] xl:overflow-hidden bg-neutral-100 rounded-xl border border-neutral-200 shadow-sm"
    >
      {/* Quick Summary Top Header */}
      <div className="bg-white border-b border-neutral-200/80 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-2xs">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              className="p-1.5 rounded-xl border border-neutral-200 text-neutral-600 hover:text-neutral-900 hover:bg-neutral-50 transition-colors shrink-0 flex items-center gap-1 text-xs font-semibold"
              title="Back"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-neutral-900 tracking-tight flex items-center gap-2 truncate">
              <span className="truncate">{assessment.title}</span>
              {assessment.isPublished && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 shrink-0">Published</span>
              )}
            </h2>
            <p className="text-xs text-neutral-500 truncate">
              Student: <span className="font-semibold text-neutral-800">{assessment.studentName}</span> {assessment.subject ? ` • ${assessment.subject}` : ''}
            </p>
          </div>
        </div>

        {/* Score & Action pills */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <button
            id="btn-view-score-summary"
            type="button"
            onClick={handleOpenReport}
            className="flex items-center gap-1.5 sm:gap-2 px-3 py-1 bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 rounded-xl text-xs font-semibold text-neutral-800 shadow-2xs shrink-0 whitespace-nowrap transition-colors cursor-pointer"
            title="View score breakdown"
          >
            <span className="hidden sm:inline">Score:</span>
            <span className="text-emerald-600 font-extrabold text-sm">{assessment.score}/{assessment.totalMarks}</span>
            <span className="text-neutral-600 text-xs">({scorePercentage}%)</span>
          </button>

          <button
            id="btn-view-grading-summary"
            type="button"
            onClick={handleOpenReport}
            className="px-3.5 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition cursor-pointer shrink-0 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="hidden sm:inline">Grading Report</span>
            <span className="sm:hidden">Report</span>
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex flex-col xl:flex-row xl:overflow-hidden min-h-0">
        {/* ================= LEFT COLUMN: EXTRACTED QUESTIONS ================= */}
        <div
          id="left-questions-pane"
          ref={leftPaneRef}
          className="w-full xl:w-[46%] bg-white xl:border-r border-b xl:border-b-0 border-neutral-200/90 flex flex-col xl:overflow-hidden xl:h-full shrink-0 min-w-0"
        >
          {/* Header Bar matching Figma */}
          <div className="px-5 py-3 border-b border-neutral-100 flex items-center justify-between shrink-0 bg-white">
            <div>
              <h3 className="text-sm font-extrabold text-neutral-900 tracking-tight">
                Questions and marks
              </h3>
              <p className="text-[11px] text-neutral-500">
                Select a question to see its answer on the sheet
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                id="btn-expand-collapse-all"
                onClick={() => {
                  if (allQuestionsExpanded) {
                    handleCollapseAll();
                  } else {
                    handleExpandAll();
                  }
                }}
                className="text-xs font-semibold text-orange-600 hover:text-orange-700 px-2.5 py-1 rounded-md hover:bg-orange-50 transition-colors shrink-0 whitespace-nowrap cursor-pointer"
              >
                {allQuestionsExpanded ? 'Collapse All' : 'Expand All'}
              </button>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div className="px-4 sm:px-5 py-2 bg-neutral-50/60 border-b border-neutral-100 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 shrink-0">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search questions or keywords..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-neutral-200 rounded-lg text-xs text-neutral-800 placeholder-neutral-400 focus:outline-none focus:border-orange-500"
              />
            </div>

            {/* Filter mode chips */}
            <div className="flex items-center gap-1 shrink-0 overflow-x-auto py-0.5 max-w-full">
              <button
                onClick={() => setFilterMode('all')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-neutral-800 text-white'
                    : 'text-neutral-600 hover:bg-neutral-200/60'
                }`}
              >
                All ({assessment.questions.length})
              </button>
              <button
                onClick={() => setFilterMode('answered')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  filterMode === 'answered'
                    ? 'bg-emerald-700 text-white'
                    : 'text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                Correct ({answeredCount})
              </button>
              <button
                onClick={() => setFilterMode('partial')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  filterMode === 'partial'
                    ? 'bg-amber-700 text-white'
                    : 'text-amber-700 hover:bg-amber-50'
                }`}
              >
                Partial ({partialCount})
              </button>
              <button
                onClick={() => setFilterMode('incorrect')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  filterMode === 'incorrect'
                    ? 'bg-rose-700 text-white'
                    : 'text-rose-700 hover:bg-rose-50'
                }`}
              >
                Incorrect ({incorrectCount})
              </button>
              <button
                onClick={() => setFilterMode('unanswered')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  filterMode === 'unanswered'
                    ? 'bg-neutral-700 text-white'
                    : 'text-neutral-600 hover:bg-neutral-200/60'
                }`}
              >
                Blank ({unansweredCount})
              </button>
            </div>
          </div>

          {/* Vertically Scrollable Questions List */}
          <div
            id="questions-scroll-list"
            className="flex-1 xl:overflow-y-auto p-4 space-y-3"
          >
            {!canEdit && (
              <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
                {assessment.isPublished ? (
                  'This result is published, so its marks can no longer be changed.'
                ) : (
                  <>
                    {assessment.usesRubric
                      ? 'This work was graded with a rubric, so marks are changed per criterion.'
                      : 'The grader stored no separate mark per question.'}{' '}
                    <Link href={`/grader/${assessment.submissionId}`} className="font-bold underline">
                      Open the full review
                    </Link>
                  </>
                )}
              </p>
            )}
            {filteredQuestions.length === 0 ? (
              <div className="text-center py-12 text-neutral-600 text-sm">
                {assessment.questions.length === 0
                  ? 'The grader returned no per-question breakdown for this submission.'
                  : 'No questions match your filter.'}
              </div>
            ) : (
              filteredQuestions.map((q) => {
                const isSelected = selectedQuestionId === q.id;
                const isExpanded = expandedIds.has(q.id);
                const spansMulti =
                  q.answerRegion?.spansMultiplePages ||
                  Boolean(q.answerRegion?.additionalRegions?.length);

                return (
                  <div
                    key={q.id}
                    id={`question-card-${q.id}`}
                    ref={isSelected ? selectedCardRef : null}
                    onClick={() => handleSelectQuestion(q.id)}
                    className={`rounded-2xl transition duration-200 cursor-pointer overflow-hidden ${
                      isSelected
                        ? 'border-2 border-orange-500 bg-white shadow-sm ring-2 ring-orange-500/10'
                        : 'border border-neutral-200/90 bg-white hover:border-neutral-300 hover:bg-neutral-50/40 shadow-2xs'
                    }`}
                  >
                    {/* Main Card Summary Row */}
                    <div className="p-4 flex items-start gap-3.5">
                      {/* Left: Question Number Circle / Sub-part Pill */}
                      <div className="shrink-0 pt-0.5">
                        <div
                          className={`min-w-8 h-8 px-1.5 rounded-full flex items-center justify-center text-xs font-extrabold ${
                            isSelected ? 'bg-orange-700 text-white' : 'bg-neutral-800 text-white'
                          }`}
                        >
                          {q.number}
                        </div>
                      </div>

                      {/* Middle: Question text & metadata tags */}
                      <div className="flex-1 min-w-0">
                        <p
                          className={`text-sm font-medium leading-snug ${
                            isSelected ? 'text-neutral-900 font-semibold' : 'text-neutral-800'
                          }`}
                        >
                          {q.text}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {/* Multi-page answer tag */}
                          {spansMulti && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200">
                              <Layers className="w-2.5 h-2.5" />
                              <span>Multi-Page Answer</span>
                            </span>
                          )}

                          {/* Section tag */}
                          {q.section && (
                            <span className="text-[11px] text-neutral-500 bg-neutral-100 px-1.5 py-0.5 rounded">
                              {q.section}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right: Marks Pill and Accordion Chevron */}
                      <div className="flex items-center gap-2 shrink-0 pt-0.5">
                        {/* Marks badge */}
                        <div
                          className={`px-2.5 py-1 rounded-full text-xs font-extrabold shadow-2xs ${
                            q.status === 'incorrect'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : q.status === 'unanswered'
                              ? 'bg-neutral-100 text-neutral-600 border border-neutral-300'
                              : q.status === 'unmatched'
                              ? 'bg-sky-50 text-sky-800 border border-sky-200'
                              : q.status === 'answered'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {marksLabel(q)}
                        </div>

                        {/* Chevron */}
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-label={`Details of question ${q.number}`}
                          onClick={(e) => handleToggleExpand(q.id, e)}
                          className="p-1 text-neutral-400 hover:text-neutral-700 rounded transition-colors"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expanded Detail Panel (AI Feedback & Breakdown) */}
                    {isExpanded && (
                      <div className="px-4 pb-4 pt-1 border-t border-neutral-100 flex flex-col gap-3.5 bg-neutral-50/50">
                        {/* AI Feedback Section (Matching Figma Screenshot) */}
                        <div className="p-3.5 bg-white border border-neutral-200/80 rounded-xl shadow-2xs flex flex-col gap-2">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-orange-500" />
                                <span>Reason</span>
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                                  q.status === 'answered'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : q.status === 'partial'
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                    : q.status === 'incorrect'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : q.status === 'unanswered'
                                    ? 'bg-neutral-100 text-neutral-600 border border-neutral-300'
                                    : 'bg-sky-50 text-sky-700 border border-sky-200'
                                }`}
                              >
                                {q.status === 'answered'
                                  ? 'Correct'
                                  : q.status === 'partial'
                                  ? 'Partial'
                                  : q.status === 'incorrect'
                                  ? 'Incorrect'
                                  : q.status === 'unanswered'
                                  ? 'Left blank'
                                  : 'Needs review'}
                              </span>
                            </div>

                            {q.answerRegion && (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSelectQuestion(q.id);
                                    if (q.answerRegion?.page) {
                                      setCurrentPage(q.answerRegion.page);
                                    }
                                  }}
                                  className={`text-[11px] font-semibold flex items-center gap-1 px-2 py-0.5 rounded transition-colors cursor-pointer ${
                                    currentPage === q.answerRegion.page && selectedQuestionId === q.id
                                      ? 'bg-orange-100 text-orange-800 border border-orange-200'
                                      : 'text-orange-600 hover:text-orange-700 hover:bg-orange-50'
                                  }`}
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>View Page {q.answerRegion.page}</span>
                                </button>
                                {q.answerRegion.additionalRegions?.map((addl, aIdx) => (
                                  <button
                                    key={aIdx}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSelectQuestion(q.id);
                                      if (addl.page) {
                                        setCurrentPage(addl.page);
                                      }
                                    }}
                                    className={`text-[11px] font-semibold flex items-center gap-1 px-2 py-0.5 rounded transition-colors cursor-pointer ${
                                      currentPage === addl.page && selectedQuestionId === q.id
                                        ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                        : 'text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50'
                                    }`}
                                  >
                                    <Layers className="w-2.5 h-2.5" />
                                    <span>Cont. Page {addl.page}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <p className="text-xs text-neutral-700 leading-relaxed">
                            {q.aiFeedback}
                          </p>

                          {q.studentAnswerText && (
                            <div className="mt-1 pt-2 border-t border-neutral-100">
                              <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                                Detected Student Answer:
                              </span>
                              <p className="text-xs text-neutral-700 leading-relaxed mt-1 font-sans">
                                {q.studentAnswerText}
                              </p>
                            </div>
                          )}

                        </div>

                        {/* Suggested Master Solution */}
                        {q.suggestedSolution && (
                          <div className="p-3 bg-blue-50/50 border border-blue-200/60 rounded-xl text-xs">
                            <span className="font-bold text-blue-900 block mb-1 flex items-center gap-1">
                              <BookOpen className="w-3 h-3 text-blue-700" />
                              <span>Correct Answer / Marking Scheme:</span>
                            </span>
                            <p className="text-blue-950/80 leading-relaxed font-sans">
                              {q.suggestedSolution}
                            </p>
                          </div>
                        )}

                        {q.criterionId && q.maxMarks !== null && !assessment.isPublished && (
                          <div
                            className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-neutral-200/80 text-xs"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="font-medium text-neutral-700 flex items-center gap-1.5">
                              <Edit3 className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden />
                              Change mark
                            </span>
                            <MarkEditor
                              questionNumber={q.number}
                              value={q.marksAwarded ?? 0}
                              max={q.maxMarks}
                              disabled={saving}
                              onSave={(marks) => void saveMark(q, marks)}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ================= RIGHT COLUMN: ANSWER SHEET VIEWER ================= */}
        <div
          id="right-sheet-pane"
          className="flex-1 min-w-0 bg-neutral-200/70 flex flex-col xl:overflow-hidden xl:h-full relative"
        >
          {/* Answer Sheet Top Toolbar */}
          <div className="min-h-14 px-4 sm:px-6 py-2 bg-white border-b border-neutral-200/80 flex flex-wrap items-center justify-between gap-2 shrink-0 shadow-2xs">
            {/* Title */}
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-orange-600 shrink-0" />
              <h3 className="text-xs sm:text-sm font-extrabold text-neutral-900 truncate">
                Answer Sheet
              </h3>
            </div>

            {/* Middle: Page Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 bg-neutral-100 px-2 py-1 rounded-xl border border-neutral-200 shrink-0">
              <button
                id="btn-page-prev"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                aria-label="Previous page"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-neutral-700 hover:bg-white disabled:opacity-30 transition-colors cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <span className="text-xs font-bold text-neutral-800 px-1 sm:px-2 shrink-0 whitespace-nowrap">
                Page {currentPage} of {Math.max(assessment.pages.length, 1)}
              </span>

              <button
                id="btn-page-next"
                onClick={() => setCurrentPage((p) => Math.min(assessment.pages.length, p + 1))}
                disabled={currentPage >= assessment.pages.length}
                aria-label="Next page"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-neutral-700 hover:bg-white disabled:opacity-30 transition-colors cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Right: Zoom & Highlight Toggles */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Highlight toggle */}
              <button
                id="btn-toggle-highlights"
                onClick={() => setHighlightEnabled((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  highlightEnabled
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : 'bg-neutral-100 text-neutral-600 border border-neutral-200'
                }`}
                aria-pressed={highlightEnabled}
                aria-label="Show answer highlights"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Highlights</span>
              </button>

              {/* Zoom Controls */}
              <div className="flex items-center bg-neutral-100 rounded-lg p-0.5 border border-neutral-200 shrink-0">
                <button
                  id="btn-zoom-out"
                  onClick={() => setZoomLevel((z) => Math.max(60, z - 15))}
                  className="p-1 text-neutral-600 hover:text-neutral-900 rounded hover:bg-white transition-colors cursor-pointer shrink-0"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-bold text-neutral-700 px-1.5 min-w-[38px] text-center font-mono shrink-0">
                  {zoomLevel}%
                </span>
                <button
                  id="btn-zoom-in"
                  onClick={() => setZoomLevel((z) => Math.min(160, z + 15))}
                  className="p-1 text-neutral-600 hover:text-neutral-900 rounded hover:bg-white transition-colors cursor-pointer shrink-0"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Document Canvas Scrollport */}
          <div
            id="sheet-canvas-scrollport"
            className="flex-1 overflow-auto p-3 sm:p-6 flex justify-center items-start"
          >
            <HandwrittenSheetRenderer
              assessment={assessment}
              currentPage={currentPage}
              selectedQuestionId={selectedQuestionId}
              onSelectQuestion={handleSelectQuestion}
              onNavigatePage={setCurrentPage}
              scale={zoomLevel}
              highlightEnabled={highlightEnabled}
            />
          </div>
        </div>
      </div>

      <Dialog open={showReportModal} onClose={() => setShowReportModal(false)} title="Grading report" size="lg">
        <p className="mb-4 text-sm text-neutral-600">
          {assessment.studentName} · {assessment.title}
        </p>
        <dl className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Score', `${assessment.score}/${assessment.totalMarks} (${scorePercentage}%)`],
            ['Full marks', answeredCount],
            ['Left blank', unansweredCount],
            ['No mark returned', unmarkedCount],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-neutral-200 p-3">
              <dt className="text-xs font-semibold text-neutral-600">{label}</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-neutral-900">{value}</dd>
            </div>
          ))}
        </dl>
        {assessment.generalFeedback && <p className="mb-5 text-sm leading-relaxed text-neutral-800">{assessment.generalFeedback}</p>}
        <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
          {assessment.questions.map((question) => (
            <li key={question.id}>
              <button
                type="button"
                onClick={() => {
                  setShowReportModal(false);
                  handleSelectQuestion(question.id);
                }}
                className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-neutral-50"
              >
                <span className="min-w-6 text-sm font-bold text-neutral-900">{question.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-neutral-800">{question.text}</span>
                  <span className="mt-1 block text-xs text-neutral-600">{question.aiFeedback}</span>
                </span>
                <span className="shrink-0 text-sm font-bold tabular-nums text-neutral-900">{marksLabel(question)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
};
