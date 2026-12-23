import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  getStudentPerformance: vi.fn(),
  updateMasteryProfile: vi.fn(async () => ({ studentId: 'roster', masteryLevel: 80 })),
  prisma: {
    student: { findFirst: vi.fn(async () => ({ id: 'roster' })) },
    user: { findUnique: vi.fn(async () => ({ email: 's@x.test' })), findFirst: vi.fn(async () => ({ id: 's', email: 's@x.test' })) },
    studentLearningProfile: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock('../config/prisma', () => ({ default: m.prisma }));
vi.mock('../services/analytics.service', () => ({ AnalyticsService: { getStudentPerformance: m.getStudentPerformance } }));
vi.mock('../services/learning-intelligence.service', () => ({
  LearningIntelligenceService: { updateMasteryProfile: m.updateMasteryProfile },
}));

import { refreshProfile } from '../api/learning/controller';
import { averagePercentage } from '../utils/score';

describe('averagePercentage', () => {
  it('is null when nothing is graded, which differs from an average of 0', () => {
    expect(averagePercentage([])).toBeNull();
    expect(averagePercentage([{ score: 5, totalMarks: 0 }])).toBeNull();
    expect(averagePercentage([{ score: 0, totalMarks: 10 }])).toBe(0);
  });

  it('averages the percentages to two decimals and skips work out of 0 marks', () => {
    expect(averagePercentage([{ score: 1, totalMarks: 3 }, { score: 10, totalMarks: 10 }, { score: 1, totalMarks: 0 }])).toBe(66.67);
  });
});

describe('refreshing a learning profile', () => {
  const refresh = async (averageScore: number | null) => {
    m.getStudentPerformance.mockResolvedValue({ averageScore, growthTrend: 'STABLE' });
    const res: any = { statusCode: 200 };
    res.status = (code: number) => ((res.statusCode = code), res);
    res.json = () => res;
    const user = { id: 's', role: 'STUDENT', organizationId: 'org', activeOrganizationId: 'org' };
    await refreshProfile({ user, params: { studentId: 's' }, query: {}, body: {}, headers: {} } as any, res);
    return res.statusCode;
  };
  beforeEach(() => vi.clearAllMocks());

  it('does not record a mastery of 0 for a student without graded work', async () => {
    expect(await refresh(null)).toBe(404);
    expect(m.updateMasteryProfile).not.toHaveBeenCalled();
  });

  it('still records a real result', async () => {
    expect(await refresh(80)).toBe(200);
    expect(m.updateMasteryProfile).toHaveBeenCalledWith('roster', 80);
  });
});
