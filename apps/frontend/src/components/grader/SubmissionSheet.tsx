'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, ErrorState, Skeleton } from '@/design-system';
import { sheetPages } from '@/lib/grading-assessment';
import { useSubmissionFile } from './useSubmissionFile';

interface SubmissionSheetProps {
  submissionId: string;
  fileUrl?: string;
  fileType?: string;
  pages?: unknown;
  studentText?: string;
  studentTextError?: string;
}

/** The submitted file, loaded through the authenticated API, and the text the AI read from it. */
export function SubmissionSheet({ submissionId, fileUrl, fileType, pages, studentText, studentTextError }: SubmissionSheetProps) {
  const [index, setIndex] = useState(0);
  const sheet = sheetPages(pages, fileType);
  const page = Array.isArray(pages) && pages.length > 0 ? sheet[index]?.pageNumber : undefined;
  const file = useSubmissionFile(fileUrl ? submissionId : null, page);

  return (
    <div>
      {sheet.length > 1 && (
        <div className="flex items-center justify-between gap-2 border-b border-neutral-200 p-2 text-sm">
          <Button variant="ghost" size="sm" aria-label="Previous page" icon={<ChevronLeft size={16} />} disabled={index === 0} onClick={() => setIndex(index - 1)} />
          <span className="tabular-nums">Page {index + 1} of {sheet.length}</span>
          <Button variant="ghost" size="sm" aria-label="Next page" icon={<ChevronRight size={16} />} disabled={index === sheet.length - 1} onClick={() => setIndex(index + 1)} />
        </div>
      )}
      {file.loading && <Skeleton height={320} radius={0} />}
      {file.error && <ErrorState message={file.error} onRetry={file.retry} />}
      {file.url && file.kind === 'image' && (
        <img src={file.url} alt={`Answer sheet, page ${index + 1}`} className="block w-full" />
      )}
      {file.url && file.kind !== 'image' && (
        <>
          <a href={file.url} target="_blank" rel="noreferrer" className="ds-focus block p-4 text-sm font-semibold underline">
            Open the submitted file
          </a>
          {file.kind === 'pdf' && <iframe src={file.url} title="Answer sheet" className="block h-[480px] w-full border-0" />}
        </>
      )}
      <div className="border-t border-neutral-200 p-4 first:border-t-0">
        <h3 className="mb-2 text-sm font-semibold">Text read from the submission</h3>
        {studentTextError ? (
          <p role="alert" className="text-sm text-amber-900">The submitted file could not be read: {studentTextError}</p>
        ) : studentText ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed" style={{ fontFamily: 'var(--font-mono)' }}>{studentText}</p>
        ) : (
          <p className="text-sm text-neutral-600">No text could be extracted.</p>
        )}
      </div>
    </div>
  );
}
