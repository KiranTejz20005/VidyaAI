-- Feedback loop: drop the all-zeros "no organization" sentinel from AiFeedback and
-- record which prompt template/version/model produced the rated output.

ALTER TABLE "AiFeedback" ALTER COLUMN "organizationId" DROP NOT NULL;

-- Existing rows written with the sentinel become genuinely org-less.
UPDATE "AiFeedback"
SET "organizationId" = NULL
WHERE "organizationId" = '00000000-0000-0000-0000-000000000000';

ALTER TABLE "AiFeedback" ADD COLUMN IF NOT EXISTS "promptTemplateId" TEXT;
ALTER TABLE "AiFeedback" ADD COLUMN IF NOT EXISTS "promptVersionId" TEXT;
ALTER TABLE "AiFeedback" ADD COLUMN IF NOT EXISTS "model" TEXT;

CREATE INDEX IF NOT EXISTS "AiFeedback_promptTemplateId_idx" ON "AiFeedback"("promptTemplateId");
CREATE INDEX IF NOT EXISTS "AiFeedback_promptVersionId_idx" ON "AiFeedback"("promptVersionId");
CREATE INDEX IF NOT EXISTS "AiFeedback_model_idx" ON "AiFeedback"("model");
CREATE INDEX IF NOT EXISTS "AiFeedback_organizationId_rating_createdAt_idx"
  ON "AiFeedback"("organizationId", "rating", "createdAt");
