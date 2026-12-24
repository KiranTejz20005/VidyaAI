'use client';

import React, { useMemo } from 'react';
import { Download, Printer, BookOpen, BarChart3, Layers, AlertCircle } from 'lucide-react';
import { Button, Dialog } from '@/design-system';
import { toCsv } from '@/lib/admin-format';
import { summarizeAttainment, type AttainmentEvidence } from '@/lib/obe-blueprint';
import { COPOMatrixData } from './COPOMatrix';

interface NbaSarReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  matrixData: COPOMatrixData;
  courseCode: string;
  courseName: string;
  attainmentResults?: AttainmentEvidence[];
}

export const NbaSarReportModal: React.FC<NbaSarReportModalProps> = ({
  isOpen,
  onClose,
  matrixData,
  courseCode,
  courseName,
  attainmentResults = []
}) => {
  // Compute PO Correlation Averages dynamically from matrixData
  const poCorrelations = useMemo(() => {
    return matrixData.pos.map((po) => {
      let sum = 0;
      let count = 0;
      matrixData.matrix.forEach((row) => {
        const mapping = row.mappings.find((m) => m.poId === po.id);
        if (mapping && mapping.weightage > 0) {
          sum += mapping.weightage;
          count++;
        }
      });
      return count > 0 ? (sum / count).toFixed(1) : '-';
    });
  }, [matrixData]);

  const summary = useMemo(() => summarizeAttainment(attainmentResults), [attainmentResults]);
  const targetByCode = useMemo(
    () => new Map(attainmentResults.map((a) => [a.coCode, `${Math.round(a.threshold * 100)}%`])),
    [attainmentResults],
  );

  const handleExportCSV = () => {
    const csv = toCsv([
      ['NBA self assessment report, criterion 3 (draft)'],
      ['Course', courseCode, courseName],
      [],
      ['CO', 'Description', 'Bloom level', ...matrixData.pos.map((p) => p.code), 'Target'],
      ...matrixData.cos.map((co) => {
        const row = matrixData.matrix.find((m) => m.coId === co.id);
        return [
          co.code,
          co.description,
          co.bloomLevel,
          ...matrixData.pos.map((po) => row?.mappings.find((m) => m.poId === po.id)?.weightage ?? 0),
          targetByCode.get(co.code) ?? '',
        ];
      }),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `NBA_SAR_draft_${courseCode}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Accreditation report draft"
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
            <h1 className="text-2xl font-black tracking-tight text-neutral-900">
              Self Assessment Report (SAR), Criterion 3
            </h1>
            <p className="text-xs font-medium text-neutral-600">
              {courseCode}: {courseName}
            </p>
            <p className="text-xs text-neutral-600">
              Draft built from this course&apos;s outcomes and graded work. It has not been checked by NBA or NAAC.
            </p>
          </div>

          {/* Section 3.1: Course Outcomes (COs) */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2 border-b border-neutral-200 pb-2">
              <BookOpen className="size-4 text-orange-500" />
              3.1 Course Outcomes (COs) Statements & Bloom Taxonomy Levels
            </h2>
            {matrixData.cos.length === 0 ? (
              <p className="text-xs text-neutral-400 italic p-3 border border-dashed rounded-lg">No Course Outcomes (COs) defined yet for this course.</p>
            ) : (
              <table className="w-full text-left text-xs border border-neutral-300 border-collapse">
                <thead>
                  <tr className="bg-neutral-100 text-neutral-700 uppercase font-bold text-[11px]">
                    <th className="p-2.5 border border-neutral-300 w-16">CO Code</th>
                    <th className="p-2.5 border border-neutral-300">Course Outcome Description</th>
                    <th className="p-2.5 border border-neutral-300 w-32">Bloom's Cognitive Level</th>
                    <th className="p-2.5 border border-neutral-300 w-24 text-center">Target Threshold</th>
                  </tr>
                </thead>
                <tbody>
                  {matrixData.cos.map((co) => (
                    <tr key={co.id} className="hover:bg-neutral-50">
                      <td className="p-2.5 border border-neutral-300 font-extrabold text-neutral-900">{co.code}</td>
                      <td className="p-2.5 border border-neutral-300 text-neutral-700">{co.description}</td>
                      <td className="p-2.5 border border-neutral-300 font-bold text-orange-600">{co.bloomLevel}</td>
                      <td className="p-2.5 border border-neutral-300 text-center font-bold text-neutral-900">{targetByCode.get(co.code) ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Section 3.2: CO-PO Mapping Matrix */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2 border-b border-neutral-200 pb-2">
              <Layers className="size-4 text-orange-500" />
              3.2 Course Articulation Matrix (CO-PO Mapping Strengths)
            </h2>
            {matrixData.cos.length === 0 || matrixData.pos.length === 0 ? (
              <p className="text-xs text-neutral-400 italic p-3 border border-dashed rounded-lg">Add Course Outcomes (CO) and Program Outcomes (PO) to view mapping matrix.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-center text-xs border border-neutral-300 border-collapse">
                  <thead>
                    <tr className="bg-neutral-100 text-neutral-700 uppercase font-bold text-[11px]">
                      <th className="p-2 border border-neutral-300 text-left">Course Outcome</th>
                      {matrixData.pos.map((po) => (
                        <th key={po.id} className="p-2 border border-neutral-300">{po.code}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrixData.cos.map((co) => {
                      const row = matrixData.matrix.find((m) => m.coId === co.id);
                      return (
                        <tr key={co.id}>
                          <td className="p-2 border border-neutral-300 text-left font-bold text-neutral-900">{co.code}</td>
                          {matrixData.pos.map((po) => {
                            const mapItem = row?.mappings.find((m) => m.poId === po.id);
                            const val = mapItem ? mapItem.weightage : 0;
                            return (
                              <td
                                key={po.id}
                                className={`p-2 border border-neutral-300 font-extrabold ${
                                  val === 3
                                    ? 'bg-blue-100 text-blue-800'
                                    : val === 2
                                    ? 'bg-blue-50 text-blue-700'
                                    : val === 1
                                    ? 'bg-slate-50 text-slate-600'
                                    : 'text-neutral-300'
                                }`}
                              >
                                {val || '-'}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    <tr className="bg-neutral-100 font-extrabold text-neutral-900">
                      <td className="p-2 border border-neutral-300 text-left uppercase text-[11px]">Average Correlation</td>
                      {poCorrelations.map((avgVal, idx) => (
                        <td key={idx} className="p-2 border border-neutral-300 text-orange-600">
                          {avgVal}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] text-neutral-500">
              Note: Mapping levels 1: Slight (Low), 2: Moderate (Medium), 3: Substantial (High). Dash (-) indicates no correlation.
            </p>
          </div>

          {/* Section 3.3: Attainment & Continuous Improvement */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wider flex items-center gap-2 border-b border-neutral-200 pb-2">
              <BarChart3 className="size-4 text-orange-500" />
              3.3 Outcome Attainment Summary & Continuous Improvement
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50 space-y-2">
                <div className="text-xs font-bold text-neutral-900 uppercase">Direct Assessment Attainment</div>
                {summary.averagePercent !== null ? (
                  <div className="text-2xl font-black text-neutral-900 tabular-nums">{summary.averagePercent}%</div>
                ) : (
                  <div className="text-sm font-bold text-amber-700 flex items-center gap-1.5">
                    <AlertCircle className="size-4" /> Not measured yet
                  </div>
                )}
                <p className="text-xs text-neutral-600">
                  {summary.measured > 0
                    ? `Average of the ${summary.measured} of ${attainmentResults.length} course outcomes that have graded work.`
                    : 'No graded work is mapped to these outcomes yet.'}
                </p>
              </div>

              <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50 space-y-2">
                <div className="text-xs font-bold text-neutral-900 uppercase">Outcomes below target</div>
                <p className="text-xs text-neutral-600">
                  {summary.measured === 0
                    ? 'Nothing to report until work is graded.'
                    : summary.belowTarget.length > 0
                    ? summary.belowTarget.map((o) => `${o.coCode} (target ${Math.round(o.threshold * 100)}%)`).join(', ')
                    : 'Every measured outcome meets its target.'}
                </p>
              </div>
            </div>
          </div>

          {/* Official Signatures */}
          <div className="pt-12 grid grid-cols-2 gap-8 text-center text-xs border-t border-neutral-200">
            <div>
              <div className="h-10 border-b border-dashed border-neutral-400 mb-2 max-w-[200px] mx-auto"></div>
              <p className="font-bold text-neutral-900">Course Coordinator Signature</p>
              <p className="text-neutral-500 text-[11px]">Faculty-in-Charge</p>
            </div>
            <div>
              <div className="h-10 border-b border-dashed border-neutral-400 mb-2 max-w-[200px] mx-auto"></div>
              <p className="font-bold text-neutral-900">Head of Department (HOD)</p>
            </div>
          </div>
        </div>
    </Dialog>
  );
};
