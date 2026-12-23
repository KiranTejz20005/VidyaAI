'use client';

import React from 'react';
import { AlertCircle, ArrowLeft, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/design-system';

interface ExtractionLoadingViewProps {
  progress: { done: number; total: number };
  errorMessage?: string | null;
  onRetry?: () => void;
  onCancel?: () => void;
}

/** Shown while the server grades. It reports only what is known: how many submissions are finished. */
export const ExtractionLoadingView: React.FC<ExtractionLoadingViewProps> = ({ progress, errorMessage, onRetry, onCancel }) => {
  if (errorMessage) {
    return (
      <div role="alert" className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 p-8 text-center">
        <AlertCircle className="h-10 w-10 text-red-700" aria-hidden />
        <h2 className="text-xl font-bold text-neutral-900">Grading did not finish</h2>
        <p className="max-w-md text-sm text-neutral-700">{errorMessage}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {onRetry && (
            <Button icon={<RefreshCw size={16} />} onClick={onRetry}>
              Try again
            </Button>
          )}
          {onCancel && (
            <Button variant="secondary" icon={<ArrowLeft size={16} />} onClick={onCancel}>
              Back
            </Button>
          )}
        </div>
      </div>
    );
  }

  const { done, total } = progress;
  return (
    <div role="status" className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 p-8 text-center">
      <Loader2 className="h-10 w-10 animate-spin text-orange-600" aria-hidden />
      <h2 className="text-xl font-bold text-neutral-900">{total > 0 ? 'Grading with AI' : 'Opening the evaluation'}</h2>
      <p className="max-w-md text-sm text-neutral-700">
        {total > 0
          ? `Submission ${Math.min(done + 1, total)} of ${total}. Handwritten sheets can take a minute or more each.`
          : 'Loading the marks and the answer sheet.'}
      </p>
      {total > 1 && (
        <div
          role="progressbar"
          aria-label="Submissions graded"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-2 w-64 max-w-full overflow-hidden rounded-full bg-neutral-200"
        >
          <div className="h-full w-full origin-left bg-orange-600 transition-transform" style={{ transform: `scaleX(${done / total})` }} />
        </div>
      )}
    </div>
  );
};
