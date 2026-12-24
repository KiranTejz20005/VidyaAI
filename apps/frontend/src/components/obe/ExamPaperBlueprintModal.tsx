'use client';

import React from 'react';
import { Download, Printer, BarChart3 } from 'lucide-react';
import { Button, Dialog } from '@/design-system';
import { humanize, toCsv } from '@/lib/admin-format';

export interface BlueprintQuestionItem {
  id: string;
  qNo: string;
  questionText: string;
  coId: string;
  bloomLevel: 'REMEMBER' | 'UNDERSTAND' | 'APPLY' | 'ANALYZE' | 'EVALUATE' | 'CREATE';
  marks: number;
  isChoice?: boolean;
}

export interface BlueprintSectionData {
  sectionName: string;
  instructions: string;
  totalSectionMarks: number;
  questions: BlueprintQuestionItem[];
}

export interface ComprehensiveBlueprint {
  id: string;
  title: string;
  examType: string;
  totalMarks: number;
  status: 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED';
  createdAt: string;
  sections: BlueprintSectionData[];
  bloomDistribution: {
    rememberUnderstand: number;
    applyAnalyze: number;
    evaluateCreate: number;
  };
  coMarksDistribution: Record<string, number>;
}

interface ExamPaperBlueprintModalProps {
  isOpen: boolean;
  onClose: () => void;
  blueprint: ComprehensiveBlueprint | null;
  courseCode: string;
  courseName: string;
}

export const ExamPaperBlueprintModal: React.FC<ExamPaperBlueprintModalProps> = ({
  isOpen,
  onClose,
  blueprint,
  courseCode,
  courseName
}) => {
  if (!blueprint) return null;

  const handleExportCSV = () => {
    const csv = toCsv([
      ['Question paper blueprint', blueprint.title],
      ['Course', courseCode, courseName],
      ['Total marks', blueprint.totalMarks],
      [],
      ['Section', 'Question', 'Text', 'Course outcome', 'Bloom level', 'Marks'],
      ...blueprint.sections.flatMap((sec) =>
        sec.questions.map((q) => [sec.sectionName, q.qNo, q.questionText, q.coId, q.bloomLevel, q.marks]),
      ),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `Blueprint_${blueprint.title.replace(/\s+/g, '_')}_${courseCode}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Question paper blueprint"
      size="xl"
      printable
      footer={
        <>
          <Button variant="secondary" onClick={handleExportCSV} icon={<Download size={16} />}>Export CSV</Button>
          <Button onClick={() => window.print()} icon={<Printer size={16} />}>Print or save as PDF</Button>
        </>
      }
    >
        <div className="space-y-8 bg-white text-slate-900">
          <div className="border-b-2 border-neutral-900 pb-6 text-center space-y-1">
            <h1 className="text-2xl font-black tracking-tight text-neutral-900">{blueprint.title}</h1>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 text-left text-xs">
              <div>
                <span className="font-bold text-neutral-500 text-[11px]">Course</span>
                <p className="font-extrabold text-neutral-900">{courseCode}: {courseName}</p>
              </div>
              <div>
                <span className="font-bold text-neutral-500 text-[11px]">Total marks</span>
                <p className="font-extrabold text-neutral-900">{blueprint.totalMarks}</p>
              </div>
              <div>
                <span className="font-bold text-neutral-500 text-[11px]">Status</span>
                <p className="font-extrabold text-neutral-900">{humanize(blueprint.status)}</p>
              </div>
            </div>
          </div>

          {/* Cognitive Weightage Distribution Summary */}
          <div className="space-y-3 bg-neutral-50 p-4 rounded-xl border border-neutral-200">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-neutral-900 flex items-center gap-1.5">
              <BarChart3 className="size-4 text-orange-500" /> Bloom's Cognitive Level Weightage Breakdown
            </h3>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="bg-white p-3 rounded-lg border border-neutral-200">
                <div className="text-[11px] font-bold uppercase text-neutral-500">Remember & Understand</div>
                <div className="text-lg font-black text-blue-600">{blueprint.bloomDistribution.rememberUnderstand}%</div>
              </div>
              <div className="bg-white p-3 rounded-lg border border-neutral-200">
                <div className="text-[11px] font-bold uppercase text-neutral-500">Apply & Analyze</div>
                <div className="text-lg font-black text-indigo-600">{blueprint.bloomDistribution.applyAnalyze}%</div>
              </div>
              <div className="bg-white p-3 rounded-lg border border-neutral-200">
                <div className="text-[11px] font-bold uppercase text-neutral-500">Evaluate & Create</div>
                <div className="text-lg font-black text-emerald-600">{blueprint.bloomDistribution.evaluateCreate}%</div>
              </div>
            </div>
          </div>

          {/* Formatted Question Paper Breakdown per Section */}
          <div className="space-y-6">
            {blueprint.sections.map((sec, sIdx) => (
              <div key={sIdx} className="space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-900 pb-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-neutral-900 uppercase">{sec.sectionName}</h3>
                    <p className="text-xs text-neutral-500 italic">{sec.instructions}</p>
                  </div>
                  <span className="text-xs font-black text-orange-600 bg-orange-50 px-2.5 py-1 rounded border border-orange-200">
                    {sec.totalSectionMarks} Marks
                  </span>
                </div>

                <div className="space-y-2.5">
                  {sec.questions.map((q) => (
                    <div
                      key={q.id}
                      className="p-3.5 bg-white rounded-xl border border-neutral-200 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-neutral-900 min-w-[32px]">{q.qNo}.</span>
                          <span className="font-semibold text-neutral-800">{q.questionText}</span>
                        </div>
                        {q.isChoice && (
                          <div className="text-[11px] text-amber-700 font-bold pl-10 italic">
                            [ OR Alternative Choice Question ]
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                        <span className="text-[11px] font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                          {q.coId}
                        </span>
                        <span className="text-[11px] font-bold text-neutral-600 uppercase bg-neutral-100 px-2 py-0.5 rounded">
                          {q.bloomLevel}
                        </span>
                        <span className="font-extrabold text-orange-600 bg-orange-50 px-2 py-0.5 rounded border border-orange-200">
                          {q.marks} Marks
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Official Signatures */}
          <div className="pt-12 grid grid-cols-2 gap-8 text-center text-xs border-t border-neutral-200">
            <div>
              <div className="h-10 border-b border-dashed border-neutral-400 mb-2 max-w-[200px] mx-auto"></div>
              <p className="font-bold text-neutral-900">Question Paper Setter Signature</p>
              <p className="text-neutral-500 text-[11px]">Subject Matter Expert</p>
            </div>
            <div>
              <div className="h-10 border-b border-dashed border-neutral-400 mb-2 max-w-[200px] mx-auto"></div>
              <p className="font-bold text-neutral-900">Moderator / HOD Approval Signature</p>
              <p className="text-neutral-500 text-[11px]">Academic Audit Committee</p>
            </div>
          </div>
        </div>
    </Dialog>
  );
};
