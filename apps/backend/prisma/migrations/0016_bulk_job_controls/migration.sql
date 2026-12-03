-- Bulk assessment job controls: cancel/retry bookkeeping, per-submission items, review flags.
-- Idempotent: safe to re-run.

ALTER TABLE "BulkAssessmentJob" ADD COLUMN IF NOT EXISTS "cancelled" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BulkAssessmentJob" ADD COLUMN IF NOT EXISTS "force" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BulkAssessmentJob" ADD COLUMN IF NOT EXISTS "bullmqJobId" TEXT;
ALTER TABLE "BulkAssessmentJob" ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP(3);
ALTER TABLE "BulkAssessmentJob" ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3);

ALTER TABLE "StudentSubmission" ADD COLUMN IF NOT EXISTS "reviewReasons" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "StudentSubmission" ADD COLUMN IF NOT EXISTS "reviewFlaggedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "BulkAssessmentItem" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "runNo" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "evaluationKey" TEXT,
    "reasonCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BulkAssessmentItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BulkAssessmentItem_jobId_submissionId_key" ON "BulkAssessmentItem"("jobId", "submissionId");
CREATE INDEX IF NOT EXISTS "BulkAssessmentItem_jobId_status_idx" ON "BulkAssessmentItem"("jobId", "status");
CREATE INDEX IF NOT EXISTS "BulkAssessmentItem_submissionId_idx" ON "BulkAssessmentItem"("submissionId");

DO $$ BEGIN
  IF to_regclass('public."BulkAssessmentJob"') IS NOT NULL THEN
    ALTER TABLE "BulkAssessmentItem"
      ADD CONSTRAINT "BulkAssessmentItem_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "BulkAssessmentJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_table THEN NULL;
END $$;
