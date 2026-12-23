export const BLOOM_LEVELS = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'] as const;
export type BloomLevel = (typeof BLOOM_LEVELS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Units created in the browser carry a temporary id; the API only accepts ids it issued. */
export function persistedId(id: string): string | undefined {
  return UUID.test(id) ? id : undefined;
}

export interface BloomDistribution {
  rememberUnderstand: number;
  applyAnalyze: number;
  evaluateCreate: number;
}

/** Share of marks per Bloom band, as whole percentages that add up to 100 (or all 0 with no marks). */
export function bloomDistribution(items: Array<{ marks: number; bloomLevel: string; count?: number }>): BloomDistribution {
  const bands = [0, 0, 0];
  for (const item of items) {
    const index = BLOOM_LEVELS.indexOf(item.bloomLevel as BloomLevel);
    if (index < 0) continue;
    bands[Math.floor(index / 2)] += item.marks * (item.count ?? 1);
  }
  const total = bands[0] + bands[1] + bands[2];
  if (total === 0) return { rememberUnderstand: 0, applyAnalyze: 0, evaluateCreate: 0 };

  const exact = bands.map((marks) => (marks / total) * 100);
  const rounded = exact.map(Math.floor);
  const byRemainder = [0, 1, 2].sort((a, b) => exact[b] - rounded[b] - (exact[a] - rounded[a]));
  const missing = 100 - (rounded[0] + rounded[1] + rounded[2]);
  for (let i = 0; i < missing; i += 1) rounded[byRemainder[i]] += 1;
  return { rememberUnderstand: rounded[0], applyAnalyze: rounded[1], evaluateCreate: rounded[2] };
}

interface CourseOutcomeRef {
  id: string;
  code: string;
}

/** Outcome codes a question template refers to that the course does not have. */
export function missingOutcomeCodes(
  sections: Array<{ questions: Array<{ coId: string }> }>,
  outcomes: CourseOutcomeRef[],
): string[] {
  const known = new Set(outcomes.flatMap((co) => [co.id, co.code.toUpperCase()]));
  const missing = new Set<string>();
  for (const section of sections) {
    for (const { coId } of section.questions) {
      if (!known.has(coId) && !known.has(coId.toUpperCase())) missing.add(coId.toUpperCase());
    }
  }
  return [...missing].sort();
}

export interface OutcomeDraft {
  code: string;
  description: string;
  bloomLevel: BloomLevel;
}

/** One starter outcome per syllabus unit, worded only from that unit's own title and topics. */
export function draftOutcomesFromUnits(
  units: Array<{ unitNumber: number; title: string; topics: string[]; bloomLevel: BloomLevel }>,
  existing: CourseOutcomeRef[],
): OutcomeDraft[] {
  const taken = new Set(existing.map((co) => co.code.toUpperCase()));
  return units
    .map((unit) => {
      const title = unit.title.replace(/^(?:unit|module|chapter)\s*\d+\s*[:.)-]\s*/i, '').trim() || unit.title;
      const topics = unit.topics.slice(0, 3).join(', ');
      const verb = unit.bloomLevel.charAt(0) + unit.bloomLevel.slice(1).toLowerCase();
      return {
        code: `CO${unit.unitNumber}`,
        description: topics ? `${verb} ${title}: ${topics}.` : `${verb} ${title}.`,
        bloomLevel: unit.bloomLevel,
      };
    })
    .filter((draft) => !taken.has(draft.code));
}

export interface AttainmentEvidence {
  coCode: string;
  /** 0 to 1. */
  attainment: number;
  threshold: number;
  metThreshold: boolean;
  /** False when no graded work maps to the outcome, so its 0 is not a result. */
  hasEvidence: boolean;
}

/** Totals for the accreditation report. Outcomes without graded work are left out, not counted as 0%. */
export function summarizeAttainment(results: readonly AttainmentEvidence[]) {
  const measured = results.filter((r) => r.hasEvidence);
  const mean = measured.reduce((sum, r) => sum + r.attainment, 0) / measured.length;
  return {
    measured: measured.length,
    averagePercent: measured.length > 0 ? Math.round(mean * 1000) / 10 : null,
    belowTarget: measured.filter((r) => !r.metThreshold),
  };
}
