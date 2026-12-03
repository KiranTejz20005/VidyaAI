import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';

export type FeedbackTargetFilter = 'tutor_message' | 'lesson_plan' | 'ai_generation';

export interface FeedbackAdminFilters {
  /** undefined = platform-wide (SUPER_ADMIN only). */
  organizationId?: string;
  from: Date;
  to: Date;
  targetType?: FeedbackTargetFilter;
}

export interface LowRatedFilters extends FeedbackAdminFilters {
  page: number;
  limit: number;
  promptTemplateId?: string;
  promptVersionId?: string;
  model?: string;
  tag?: string;
  hasComment?: boolean;
}

const rate = (positive: number, total: number) => (total === 0 ? null : positive / total);

function baseWhere(f: FeedbackAdminFilters): Prisma.AiFeedbackWhereInput {
  return {
    ...(f.organizationId ? { organizationId: f.organizationId } : {}),
    ...(f.targetType ? { targetType: f.targetType } : {}),
    createdAt: { gte: f.from, lte: f.to },
  };
}

interface Bucket {
  total: number;
  positive: number;
  negative: number;
}
const addTo = (b: Bucket, rating: string, n: number) => {
  b.total += n;
  if (rating === 'POSITIVE') b.positive += n;
  else if (rating === 'NEGATIVE') b.negative += n;
};
const emptyBucket = (): Bucket => ({ total: 0, positive: 0, negative: 0 });
const withRate = <T extends Bucket>(b: T) => ({ ...b, positiveRate: rate(b.positive, b.total) });
const byTotalDesc = <T extends Bucket>(a: T, b: T) => b.total - a.total;

export async function getFeedbackSummary(f: FeedbackAdminFilters) {
  const where = baseWhere(f);

  const orgSql = f.organizationId ? Prisma.sql`AND "organizationId" = ${f.organizationId}` : Prisma.empty;
  const typeSql = f.targetType ? Prisma.sql`AND "targetType" = ${f.targetType}` : Prisma.empty;

  const [typeRows, promptRows, trendRows] = await Promise.all([
    prisma.aiFeedback.groupBy({ by: ['targetType', 'rating'], where, _count: { _all: true } }),
    prisma.aiFeedback.groupBy({
      by: ['promptTemplateId', 'promptVersionId', 'model', 'rating'],
      where,
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ day: string; rating: string; count: bigint | number }>>(Prisma.sql`
      SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
             "rating", COUNT(*) AS count
      FROM "AiFeedback"
      WHERE "createdAt" >= ${f.from} AND "createdAt" <= ${f.to} ${orgSql} ${typeSql}
      GROUP BY 1, 2
      ORDER BY 1 ASC`),
  ]);

  const overall = emptyBucket();
  const byType = new Map<string, Bucket>();
  for (const row of typeRows) {
    const n = row._count._all;
    addTo(overall, row.rating, n);
    const bucket = byType.get(row.targetType) ?? emptyBucket();
    addTo(bucket, row.rating, n);
    byType.set(row.targetType, bucket);
  }

  const byPrompt = new Map<
    string,
    Bucket & { promptTemplateId: string | null; promptVersionId: string | null; model: string | null }
  >();
  const byModel = new Map<string, Bucket & { model: string | null }>();
  for (const row of promptRows) {
    const n = row._count._all;
    const pKey = `${row.promptTemplateId}|${row.promptVersionId}|${row.model}`;
    const p =
      byPrompt.get(pKey) ??
      { ...emptyBucket(), promptTemplateId: row.promptTemplateId, promptVersionId: row.promptVersionId, model: row.model };
    addTo(p, row.rating, n);
    byPrompt.set(pKey, p);
    const m = byModel.get(String(row.model)) ?? { ...emptyBucket(), model: row.model };
    addTo(m, row.rating, n);
    byModel.set(String(row.model), m);
  }

  const trend = new Map<string, Bucket>();
  for (const row of trendRows) {
    const b = trend.get(row.day) ?? emptyBucket();
    addTo(b, row.rating, Number(row.count));
    trend.set(row.day, b);
  }

  return {
    window: { from: f.from.toISOString(), to: f.to.toISOString() },
    total: overall.total,
    positive: overall.positive,
    negative: overall.negative,
    positiveRate: rate(overall.positive, overall.total),
    averageRating: overall.total === 0 ? null : (overall.positive - overall.negative) / overall.total,
    byTargetType: [...byType.entries()].map(([targetType, b]) => ({ targetType, ...withRate(b) })).sort(byTotalDesc),
    byPromptTemplate: [...byPrompt.values()].map(withRate).sort(byTotalDesc),
    byModel: [...byModel.values()].map(withRate).sort(byTotalDesc),
    trend: [...trend.entries()].map(([date, b]) => ({ date, ...b })),
  };
}

const PREVIEW_LEN = 200;
const preview = (text: string | null | undefined) => (text ? text.slice(0, PREVIEW_LEN) : null);

async function loadPreviews(rows: Array<{ targetType: string; targetId: string }>) {
  const ids = (type: string) => rows.filter((r) => r.targetType === type).map((r) => r.targetId);
  const [msgs, plans, assignments] = await Promise.all([
    ids('tutor_message').length
      ? prisma.tutorMessage.findMany({ where: { id: { in: ids('tutor_message') } }, select: { id: true, content: true } })
      : [],
    ids('lesson_plan').length
      ? prisma.lessonPlan.findMany({ where: { id: { in: ids('lesson_plan') } }, select: { id: true, title: true } })
      : [],
    ids('ai_generation').length
      ? prisma.assignment.findMany({ where: { id: { in: ids('ai_generation') } }, select: { id: true, title: true } })
      : [],
  ]);
  const map = new Map<string, string | null>();
  for (const m of msgs) map.set(`tutor_message:${m.id}`, preview(m.content));
  for (const p of plans) map.set(`lesson_plan:${p.id}`, preview(p.title));
  for (const a of assignments) map.set(`ai_generation:${a.id}`, preview(a.title));
  return map;
}

export async function getLowRatedFeedback(f: LowRatedFilters) {
  const where: Prisma.AiFeedbackWhereInput = {
    ...baseWhere(f),
    rating: 'NEGATIVE',
    ...(f.promptTemplateId ? { promptTemplateId: f.promptTemplateId } : {}),
    ...(f.promptVersionId ? { promptVersionId: f.promptVersionId } : {}),
    ...(f.model ? { model: f.model } : {}),
    ...(f.tag ? { tags: { has: f.tag } } : {}),
    ...(f.hasComment === true ? { comment: { not: null } } : {}),
    ...(f.hasComment === false ? { comment: null } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.aiFeedback.count({ where }),
    prisma.aiFeedback.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (f.page - 1) * f.limit,
      take: f.limit,
    }),
  ]);
  const previews = await loadPreviews(rows);

  return {
    items: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      userId: r.userId,
      organizationId: r.organizationId,
      targetType: r.targetType,
      targetId: r.targetId,
      rating: r.rating,
      tags: r.tags,
      comment: r.comment,
      promptTemplateId: r.promptTemplateId,
      promptVersionId: r.promptVersionId,
      model: r.model,
      targetPreview: previews.get(`${r.targetType}:${r.targetId}`) ?? null,
    })),
    page: f.page,
    limit: f.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / f.limit)),
  };
}
