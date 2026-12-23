'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { NativeSelect } from '@/components/ui/native-select';
import { Button, Card, ErrorState, LoadingState } from '@/design-system';
import { requestErrorMessage } from '@/lib/grading-review';
import {
  getGradingConfigOrNull,
  saveGradingConfig,
  uploadAnswerSheets,
  uploadQuestionPaper,
} from '@/services/grading.service';
import type { Rubric } from '@/types/rubric.types';

const ACCEPT = '.pdf,.docx,.txt,.png,.jpg,.jpeg';

interface GradingSetupPanelProps {
  assignment: { id: string; title: string };
  rubrics: Rubric[];
  rubricsError: string | null;
  onRetryRubrics: () => void;
  onBack: () => void;
  onSheetsUploaded: () => void;
}

function FileButton({ label, multiple, loading, disabled, onFiles }: {
  label: string;
  multiple?: boolean;
  loading: boolean;
  disabled: boolean;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="secondary" icon={<Upload size={16} />} loading={loading} disabled={disabled} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept={ACCEPT}
        aria-label={label}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

/** Rubric, question paper, answer key and scanned sheets for one assignment. */
export function GradingSetupPanel({ assignment, rubrics, rubricsError, onRetryRubrics, onBack, onSheetsUploaded }: GradingSetupPanelProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rubricId, setRubricId] = useState('');
  const [answerKey, setAnswerKey] = useState('');
  const [autoEvaluate, setAutoEvaluate] = useState(true);
  const [paperName, setPaperName] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'paper' | 'sheets' | null>(null);
  const fieldId = useId();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const config = await getGradingConfigOrNull(assignment.id);
      setRubricId(config?.rubricId ?? '');
      setAnswerKey(config?.answerKeyText ?? '');
      setAutoEvaluate(config?.autoEvaluate !== false);
      setPaperName(config?.questionPaperName ?? null);
    } catch (err) {
      // The form stays hidden: saving it now would replace the stored answer key with an empty one.
      setLoadError(requestErrorMessage(err, 'The grading setup could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [assignment.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setBusy('save');
    try {
      await saveGradingConfig(assignment.id, { rubricId: rubricId || null, answerKeyText: answerKey, autoEvaluate });
      toast.success('Grading setup saved');
    } catch (err) {
      toast.error(requestErrorMessage(err, 'The grading setup was not saved.'));
    } finally {
      setBusy(null);
    }
  };

  const uploadPaper = async (file: File) => {
    setBusy('paper');
    try {
      const config = await uploadQuestionPaper(assignment.id, file);
      setPaperName(config.questionPaperName ?? file.name);
      toast.success('Question paper uploaded');
    } catch (err) {
      toast.error(requestErrorMessage(err, 'The question paper was not uploaded.'));
    } finally {
      setBusy(null);
    }
  };

  const uploadSheets = async (files: File[]) => {
    setBusy('sheets');
    try {
      const results = await uploadAnswerSheets(assignment.id, files);
      const graded = results.filter((r) => r.evaluated).length;
      toast.success(`${results.length} uploaded, ${graded} graded`);
      const problems = [...new Set(results.map((r) => r.error ?? r.pendingReason).filter(Boolean))];
      if (problems.length > 0) toast.error(`${results.length - graded} not graded: ${problems.slice(0, 2).join(' ')}`, { duration: 8000 });
      onSheetsUploaded();
    } catch (err) {
      toast.error(requestErrorMessage(err, 'The answer sheets were not uploaded.'));
    } finally {
      setBusy(null);
    }
  };

  const missingRubric = rubricId !== '' && !rubrics.some((r) => r.id === rubricId);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 pb-10">
      <div>
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack} style={{ paddingLeft: 0 }}>
          Back to submissions
        </Button>
        <h1 className="page-title mt-2">Grading setup</h1>
        <p className="page-subtitle">{assignment.title}</p>
      </div>

      {loading ? (
        <LoadingState lines={6} />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-2">
          <Card>
            <h2 className="mb-4 text-base font-bold">How the AI should grade</h2>
            <div className="flex flex-col gap-5">
              <div>
                <label className="label" htmlFor={`${fieldId}-rubric`}>Rubric</label>
                <NativeSelect id={`${fieldId}-rubric`} aria-label="Rubric" className="input" value={rubricId} onChange={(e) => setRubricId(e.target.value)}>
                  <option value="">No rubric (mark each question)</option>
                  {missingRubric && <option value={rubricId}>Current rubric</option>}
                  {rubrics.map((r) => (
                    <option key={r.id} value={r.id}>{r.title}</option>
                  ))}
                </NativeSelect>
                {rubricsError && (
                  <p role="alert" className="mt-2 text-sm text-red-700">
                    {rubricsError}{' '}
                    <button type="button" className="ds-focus font-semibold underline" onClick={onRetryRubrics}>Try again</button>
                  </p>
                )}
              </div>
              <div>
                <label className="label" htmlFor={`${fieldId}-key`}>Answer key</label>
                <textarea
                  id={`${fieldId}-key`}
                  className="input"
                  rows={8}
                  placeholder="Correct answers or marking notes"
                  value={answerKey}
                  onChange={(e) => setAnswerKey(e.target.value)}
                />
              </div>
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={autoEvaluate} onChange={(e) => setAutoEvaluate(e.target.checked)} />
                Grade answer sheets as soon as they are uploaded
              </label>
              <Button onClick={() => void save()} loading={busy === 'save'} disabled={busy !== null}>Save setup</Button>
            </div>
          </Card>

          <Card>
            <h2 className="mb-4 text-base font-bold">Files</h2>
            <div className="flex flex-col gap-6">
              <div>
                <h3 className="text-sm font-semibold">Question paper</h3>
                <p className="mb-3 mt-1 text-sm text-neutral-600">
                  {paperName ? `Current file: ${paperName}` : 'Add the paper if it was not made in VidyaAI, so answers can be matched to questions.'}
                </p>
                <FileButton
                  label={paperName ? 'Replace question paper' : 'Upload question paper'}
                  loading={busy === 'paper'}
                  disabled={busy !== null}
                  onFiles={([file]) => void uploadPaper(file)}
                />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Answer sheets</h3>
                <p className="mb-3 mt-1 text-sm text-neutral-600">
                  One file per student, named after the student. A file with the same name replaces the earlier one. Save the setup first.
                </p>
                <FileButton
                  label="Upload answer sheets"
                  multiple
                  loading={busy === 'sheets'}
                  disabled={busy !== null}
                  onFiles={(files) => void uploadSheets(files)}
                />
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
