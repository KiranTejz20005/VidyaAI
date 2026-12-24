'use client';

import React, { useEffect, useRef } from 'react';
import { FileText, Layers, Loader2 } from 'lucide-react';
import type { AdditionalAnswerRegion, AssessmentData, QuestionItem, QuestionStatus } from './graderTypes';
import { useSubmissionFile } from './useSubmissionFile';

interface HandwrittenSheetRendererProps {
  assessment: AssessmentData;
  currentPage: number;
  selectedQuestionId: string | null;
  onSelectQuestion: (questionId: string) => void;
  onNavigatePage?: (page: number) => void;
  scale: number;
  highlightEnabled: boolean;
}

const BOX_STYLE: Record<QuestionStatus, { idle: string; selected: string; badge: string }> = {
  answered: { idle: 'border-emerald-500/80 bg-emerald-400/5', selected: 'border-emerald-600 bg-emerald-500/20 ring-emerald-500/30', badge: 'bg-emerald-700' },
  partial: { idle: 'border-amber-500/80 bg-amber-400/5', selected: 'border-amber-600 bg-amber-400/20 ring-amber-500/30', badge: 'bg-amber-700' },
  incorrect: { idle: 'border-rose-500/80 bg-rose-500/5', selected: 'border-rose-600 bg-rose-500/20 ring-rose-500/30', badge: 'bg-rose-700' },
  unanswered: { idle: 'border-neutral-400/80', selected: 'border-neutral-500 bg-neutral-500/15 ring-neutral-400/30', badge: 'bg-neutral-600' },
  unmatched: { idle: 'border-sky-500/80', selected: 'border-sky-600 bg-sky-400/15 ring-sky-500/30', badge: 'bg-sky-700' },
};

export const marksLabel = (q: Pick<QuestionItem, 'marksAwarded' | 'maxMarks'>): string =>
  `${q.marksAwarded ?? '–'}/${q.maxMarks ?? '?'}`;

const percent = (value: number) => `${Math.max(0, Math.min(100, value))}%`;

export const HandwrittenSheetRenderer: React.FC<HandwrittenSheetRendererProps> = ({
  assessment,
  currentPage,
  selectedQuestionId,
  onSelectQuestion,
  onNavigatePage,
  scale,
  highlightEnabled,
}) => {
  const activeRef = useRef<HTMLButtonElement>(null);
  const hasPages = assessment.pages.length > 0;
  const file = useSubmissionFile(hasPages ? assessment.submissionId : null, currentPage);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'center' });
  }, [selectedQuestionId, currentPage, file.url]);

  if (!hasPages) return <TypedAnswers {...{ assessment, selectedQuestionId, onSelectQuestion }} />;

  const selected = assessment.questions.find((q) => q.id === selectedQuestionId);
  const selectedPages = [
    ...new Set(
      [selected?.answerRegion, ...(selected?.answerRegion?.additionalRegions ?? [])]
        .map((r) => r?.page)
        .filter((p): p is number => Boolean(p)),
    ),
  ];

  const boxes = assessment.questions.flatMap((question) => {
    if (!question.answerRegion) return [];
    const regions: AdditionalAnswerRegion[] = [question.answerRegion, ...(question.answerRegion.additionalRegions ?? [])];
    return regions
      .map((region, index) => ({ question, region, index }))
      .filter(({ region }) => region.page === currentPage);
  });

  return (
    <div
      className="relative flex w-full flex-col items-center py-2"
      style={{ transform: `scale(${scale / 100})`, transformOrigin: 'top center' }}
    >
      {selectedPages.length > 1 && onNavigatePage && (
        <div className="mb-3 flex w-full max-w-[700px] flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-900 p-2.5 text-xs text-white">
          <span className="flex items-center gap-2 font-bold">
            <Layers className="h-4 w-4 shrink-0" aria-hidden /> Question {selected?.number} continues on another page
          </span>
          <span className="flex gap-1.5">
            {selectedPages.map((p) => (
              <button
                key={p}
                type="button"
                aria-current={currentPage === p ? 'page' : undefined}
                onClick={() => onNavigatePage(p)}
                className={`rounded-lg px-2.5 py-1 font-bold ${currentPage === p ? 'bg-white text-indigo-950' : 'bg-indigo-700 text-white hover:bg-indigo-600'}`}
              >
                Page {p}
              </button>
            ))}
          </span>
        </div>
      )}

      <div className="relative w-full max-w-[700px] overflow-hidden rounded-sm border border-neutral-300 bg-white shadow-xl">
        {file.loading && (
          <div role="status" className="flex min-h-[480px] items-center justify-center gap-2 text-sm text-neutral-600">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading page {currentPage}...
          </div>
        )}
        {file.error && (
          <div role="alert" className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-6 text-center text-sm text-neutral-700">
            <p>{file.error}</p>
            <button type="button" onClick={file.retry} className="font-bold text-orange-700 underline">
              Try again
            </button>
          </div>
        )}
        {file.url && file.kind === 'image' && (
          <>
            <img src={file.url} alt={`Answer sheet of ${assessment.studentName}, page ${currentPage}`} className="block h-auto w-full select-none" />
            {highlightEnabled &&
              boxes.map(({ question, region, index }) => {
                const isSelected = selectedQuestionId === question.id;
                const style = BOX_STYLE[question.status];
                return (
                  <button
                    key={`${question.id}-${index}`}
                    ref={isSelected ? activeRef : null}
                    type="button"
                    aria-label={`Answer to question ${question.number}${index > 0 ? ', continued' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectQuestion(question.id)}
                    style={{
                      top: percent(region.topPercent),
                      left: percent(region.leftPercent),
                      width: percent(Math.min(100 - region.leftPercent, region.widthPercent)),
                      height: percent(Math.min(100 - region.topPercent, region.heightPercent)),
                    }}
                    className={`absolute rounded-lg ${isSelected ? `z-20 border-2 ring-4 ${style.selected}` : `z-10 border border-dashed ${style.idle}`}`}
                  >
                    <span className={`absolute -top-3 left-2 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold text-white ${style.badge}`}>
                      {question.number}
                      {index > 0 ? ' (cont.)' : ''} · {marksLabel(question)}
                    </span>
                  </button>
                );
              })}
          </>
        )}
        {file.url && file.kind !== 'image' && (
          <div className="flex flex-col">
            <a href={file.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 border-b border-neutral-200 p-3 text-sm font-semibold text-orange-700 underline">
              <FileText className="h-4 w-4" aria-hidden /> Open the submitted file
            </a>
            {file.kind === 'pdf' && (
              <iframe src={file.url} title={`Answer sheet of ${assessment.studentName}`} className="block h-[760px] w-full border-0" />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/** Typed work has no page image, so the answers are shown as the text the grader read. */
function TypedAnswers({
  assessment,
  selectedQuestionId,
  onSelectQuestion,
}: Pick<HandwrittenSheetRendererProps, 'assessment' | 'selectedQuestionId' | 'onSelectQuestion'>) {
  const answered = assessment.questions.filter((q) => q.studentAnswerText);
  return (
    <div className="flex w-full max-w-[700px] flex-col gap-4 rounded-xl border border-neutral-300 bg-white p-5">
      {assessment.studentTextError ? (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          The submitted file could not be read: {assessment.studentTextError}
        </p>
      ) : (
        assessment.studentText && (
          <section>
            <h4 className="mb-2 text-sm font-bold text-neutral-900">Submitted text</h4>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">{assessment.studentText}</p>
          </section>
        )
      )}
      {answered.length > 0 && (
        <section>
          <h4 className="mb-2 text-sm font-bold text-neutral-900">Answers as matched by the AI</h4>
          <ul className="flex flex-col gap-2">
            {answered.map((q) => (
              <li key={q.id}>
                <button
                  type="button"
                  aria-pressed={selectedQuestionId === q.id}
                  onClick={() => onSelectQuestion(q.id)}
                  className={`w-full rounded-lg border p-3 text-left text-sm ${selectedQuestionId === q.id ? 'border-orange-500 bg-orange-50' : 'border-neutral-200 hover:bg-neutral-50'}`}
                >
                  <span className="font-bold">
                    {q.number} · {marksLabel(q)}
                  </span>
                  <span className="mt-1 block whitespace-pre-wrap text-neutral-800">{q.studentAnswerText}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!assessment.studentText && !assessment.studentTextError && answered.length === 0 && (
        <p className="text-sm text-neutral-700">There is no text to show for this submission.</p>
      )}
    </div>
  );
}
