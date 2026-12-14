import prisma from '../../config/prisma';
import { ApiError } from '../../api/common/errors';
import { AttainmentService } from './attainment.service';

export interface AccreditationReport {
  reportType: string;
  generatedAt: string;
  course: { id: string; code: string; name: string };
  threshold: number;
  summary: {
    totalCOs: number;
    cosMeetingTarget: number;
    overallCoAttainment: number;
    totalPOs: number;
    posMeetingTarget: number;
    overallPoAttainment: number;
  };
  courseOutcomes: Array<{ code: string; description: string; attainment: number; met: boolean }>;
  programOutcomes: Array<{ code: string; attainment: number; met: boolean; contributingCOs: number }>;
  bloomDistribution: Record<string, number>;
  cqiActions: Array<{ target: string; kind: 'CO' | 'PO'; attainment: number; action: string }>;
  markdown: string;
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Builds an accreditation (NBA/NAAC style) report from live attainment data. */
export async function buildAccreditationReport(
  organizationId: string,
  courseId: string,
  reportType: string,
  threshold = 0.6,
): Promise<AccreditationReport> {
  const course = await prisma.course.findFirst({
    where: { id: courseId, organizationId },
    select: { id: true, code: true, name: true },
  });
  if (!course) throw ApiError.notFound('Course not found');

  const [co, po, outcomes] = await Promise.all([
    AttainmentService.calculateCoAttainment(courseId, organizationId, threshold),
    AttainmentService.calculatePoAttainment(organizationId, threshold),
    prisma.courseOutcome.findMany({ where: { courseId, organizationId }, select: { bloomLevel: true } }),
  ]);

  const bloomDistribution: Record<string, number> = {};
  for (const o of outcomes) bloomDistribution[o.bloomLevel] = (bloomDistribution[o.bloomLevel] ?? 0) + 1;

  const courseOutcomes = co.outcomes.map((o) => ({
    code: o.coCode,
    description: o.description,
    attainment: o.attainment,
    met: o.metThreshold,
  }));
  const programOutcomes = po.programOutcomes.map((o) => ({
    code: o.poCode,
    attainment: o.attainment,
    met: o.metThreshold,
    contributingCOs: o.contributingCOs,
  }));

  const cqiActions: AccreditationReport['cqiActions'] = [
    ...courseOutcomes
      .filter((o) => !o.met)
      .map((o) => ({
        target: o.code,
        kind: 'CO' as const,
        attainment: o.attainment,
        action: `Review assessment coverage and teaching plan for ${o.code}; target is ${pct(threshold)}.`,
      })),
    ...programOutcomes
      .filter((o) => !o.met)
      .map((o) => ({
        target: o.code,
        kind: 'PO' as const,
        attainment: o.attainment,
        action:
          o.contributingCOs === 0
            ? `Map at least one course outcome to ${o.code}.`
            : `Strengthen the contributing course outcomes for ${o.code}.`,
      })),
  ];

  const summary = {
    totalCOs: courseOutcomes.length,
    cosMeetingTarget: courseOutcomes.filter((o) => o.met).length,
    overallCoAttainment: co.overallAttainment,
    totalPOs: programOutcomes.length,
    posMeetingTarget: programOutcomes.filter((o) => o.met).length,
    overallPoAttainment: po.overallAttainment,
  };

  const markdown = [
    `# ${reportType} Report: ${course.code} ${course.name}`,
    '',
    `Target threshold: ${pct(threshold)}`,
    '',
    '## Summary',
    `- Course outcomes meeting target: ${summary.cosMeetingTarget}/${summary.totalCOs} (overall ${pct(summary.overallCoAttainment)})`,
    `- Program outcomes meeting target: ${summary.posMeetingTarget}/${summary.totalPOs} (overall ${pct(summary.overallPoAttainment)})`,
    '',
    '## Course outcome attainment',
    ...courseOutcomes.map((o) => `- ${o.code}: ${pct(o.attainment)} ${o.met ? '(met)' : '(below target)'}`),
    '',
    '## Program outcome attainment',
    ...programOutcomes.map((o) => `- ${o.code}: ${pct(o.attainment)} ${o.met ? '(met)' : '(below target)'}`),
    '',
    "## Bloom's distribution (course outcomes)",
    ...Object.entries(bloomDistribution).map(([k, v]) => `- ${k}: ${v}`),
    '',
    `## CQI actions (${cqiActions.length})`,
    ...(cqiActions.length ? cqiActions.map((a) => `- [${a.kind}] ${a.target} (${pct(a.attainment)}): ${a.action}`) : ['- None. All outcomes meet the target.']),
  ].join('\n');

  return {
    reportType,
    generatedAt: new Date().toISOString(),
    course,
    threshold,
    summary,
    courseOutcomes,
    programOutcomes,
    bloomDistribution,
    cqiActions,
    markdown,
  };
}
