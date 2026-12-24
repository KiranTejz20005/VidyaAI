import { describe, expect, it } from 'vitest';
import { bloomDistribution, draftOutcomesFromUnits, missingOutcomeCodes, persistedId, summarizeAttainment } from '../obe-blueprint';

it('sends only ids the API issued', () => {
  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  expect(persistedId(id)).toBe(id);
  expect(persistedId('unit-1700000000')).toBeUndefined();
});

describe('bloomDistribution', () => {
  it('weights by marks and question count', () => {
    // 2 x 5 = 10 of 40 marks, 1 x 30 = 30 of 40 marks
    expect(bloomDistribution([{ marks: 5, count: 2, bloomLevel: 'REMEMBER' }, { marks: 30, bloomLevel: 'ANALYZE' }])).toEqual({
      rememberUnderstand: 25, applyAnalyze: 75, evaluateCreate: 0,
    });
  });
  it('always adds up to 100, or 0 without marks', () => {
    const thirds = bloomDistribution(['UNDERSTAND', 'APPLY', 'CREATE'].map((bloomLevel) => ({ marks: 1, bloomLevel })));
    expect(Object.values(thirds).sort()).toEqual([33, 33, 34]);
    expect(Object.values(bloomDistribution([{ marks: 5, bloomLevel: 'UNKNOWN' }]))).toEqual([0, 0, 0]);
  });
});

it('names outcome codes the course lacks', () => {
  const sections = [{ questions: [{ coId: 'co1' }, { coId: 'CO3' }, { coId: 'CO2' }, { coId: 'CO3' }, { coId: 'id-9' }] }];
  expect(missingOutcomeCodes(sections, [{ id: 'x', code: 'CO1' }, { id: 'id-9', code: 'CO9' }])).toEqual(['CO2', 'CO3']);
});

it('drafts outcomes only from the syllabus and skips existing codes', () => {
  const units = [
    { unitNumber: 1, title: 'Unit 1: Algebra', topics: ['Sets', 'Groups'], bloomLevel: 'APPLY' as const },
    { unitNumber: 2, title: 'Calculus', topics: [], bloomLevel: 'ANALYZE' as const },
  ];
  expect(draftOutcomesFromUnits(units, [{ id: 'x', code: 'co2' }])).toEqual([
    { code: 'CO1', description: 'Apply Algebra: Sets, Groups.', bloomLevel: 'APPLY' },
  ]);
});

describe('summarizeAttainment', () => {
  const outcome = (coCode: string, attainment: number, metThreshold: boolean, hasEvidence = true) => ({
    coCode, attainment, metThreshold, hasEvidence, threshold: 0.6,
  });

  it('leaves outcomes without graded work out of the average and the below-target list', () => {
    const summary = summarizeAttainment([outcome('CO1', 0.8, true), outcome('CO2', 0.5, false), outcome('CO3', 0, false, false)]);
    expect(summary.averagePercent).toBe(65);
    expect(summary.measured).toBe(2);
    expect(summary.belowTarget.map((o) => o.coCode)).toEqual(['CO2']);
  });

  it('reports no average when nothing is graded', () => {
    expect(summarizeAttainment([outcome('CO1', 0, false, false)]).averagePercent).toBeNull();
  });
});
