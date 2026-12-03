-- Persisted thumbs up/down feedback on AI output (tutor answers, lesson plans, generations).

CREATE TABLE IF NOT EXISTS "AiFeedback" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "rating" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiFeedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AiFeedback_userId_targetType_targetId_key"
  ON "AiFeedback"("userId", "targetType", "targetId");

CREATE INDEX IF NOT EXISTS "AiFeedback_targetType_targetId_idx"
  ON "AiFeedback"("targetType", "targetId");

CREATE INDEX IF NOT EXISTS "AiFeedback_organizationId_idx"
  ON "AiFeedback"("organizationId");

DO $$
BEGIN
  IF to_regclass('public."User"') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint WHERE conname = 'AiFeedback_userId_fkey'
     ) THEN
    ALTER TABLE "AiFeedback"
      ADD CONSTRAINT "AiFeedback_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_table THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;
