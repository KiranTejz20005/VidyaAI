'use client';

import { useEffect, useState } from 'react';
import { clampMarks } from '@/lib/grading-assessment';
import { validateCriterionScore } from '@/lib/grading-review';

interface MarkEditorProps {
  questionNumber: string;
  value: number;
  max: number;
  disabled: boolean;
  onSave: (marks: number) => void;
}

const STEP_BUTTON =
  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-neutral-100 font-bold text-neutral-800 hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40';

export function MarkEditor({ questionNumber, value, max, disabled, onSave }: MarkEditorProps) {
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(String(value));
    setError(null);
  }, [value]);

  const commit = () => {
    const result = validateCriterionScore(draft, max);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    if (result.value !== value) onSave(result.value);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label={`Take one mark off question ${questionNumber}`} disabled={disabled || value <= 0} onClick={() => onSave(clampMarks(value - 1, max))} className={STEP_BUTTON}>
          −
        </button>
        <input
          inputMode="decimal"
          aria-label={`Marks for question ${questionNumber}, maximum ${max}`}
          aria-invalid={Boolean(error)}
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className="h-9 w-14 rounded-lg border border-neutral-300 text-center text-sm font-bold tabular-nums disabled:bg-neutral-100"
        />
        <button type="button" aria-label={`Add one mark to question ${questionNumber}`} disabled={disabled || value >= max} onClick={() => onSave(clampMarks(value + 1, max))} className={STEP_BUTTON}>
          +
        </button>
        <span className="font-medium text-neutral-600">/ {max}</span>
      </div>
      {error && (
        <p role="alert" className="text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
