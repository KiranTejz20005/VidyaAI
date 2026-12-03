-- Grading review workflow: immutable AI output, review state, optimistic-lock version, publish state.
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "aiScore" DOUBLE PRECISION;
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "aiCriteriaGrades" JSONB;
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "aiConfidence" DOUBLE PRECISION;
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "flaggedReasons" JSONB;
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "aiEvaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "reviewStatus" TEXT NOT NULL DEFAULT 'PENDING_REVIEW';
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT;
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "publishedAt" TIMESTAMP(3);
ALTER TABLE "SubmissionEvaluation" ADD COLUMN IF NOT EXISTS "publishedBy" TEXT;

ALTER TABLE "EvaluationRevision" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'OVERRIDE';
ALTER TABLE "EvaluationRevision" ADD COLUMN IF NOT EXISTS "fromVersion" INTEGER;
ALTER TABLE "EvaluationRevision" ADD COLUMN IF NOT EXISTS "toVersion" INTEGER;

CREATE INDEX IF NOT EXISTS "SubmissionEvaluation_reviewStatus_idx" ON "SubmissionEvaluation"("reviewStatus");
CREATE INDEX IF NOT EXISTS "SubmissionEvaluation_publishedAt_idx" ON "SubmissionEvaluation"("publishedAt");

-- Backfill (only rows that have not been migrated yet).
UPDATE "SubmissionEvaluation" SET "aiScore" = "score"
  WHERE "aiScore" IS NULL AND "isOverridden" = false;

UPDATE "SubmissionEvaluation" e
  SET "reviewStatus" = 'PUBLISHED', "publishedAt" = COALESCE(e."publishedAt", e."updatedAt")
  FROM "StudentSubmission" s
  WHERE s."id" = e."submissionId" AND s."status" = 'RESULT_PUBLISHED'
    AND e."reviewStatus" = 'PENDING_REVIEW';

-- Revision history is append-only: block UPDATE (cascade deletes with the evaluation still work).
CREATE OR REPLACE FUNCTION "evaluation_revision_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'EvaluationRevision rows are immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "evaluation_revision_no_update" ON "EvaluationRevision";
CREATE TRIGGER "evaluation_revision_no_update"
  BEFORE UPDATE ON "EvaluationRevision"
  FOR EACH ROW EXECUTE FUNCTION "evaluation_revision_immutable"();
