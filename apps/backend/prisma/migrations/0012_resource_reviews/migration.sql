-- Colleague ratings and reviews on library resources.

CREATE TABLE IF NOT EXISTS "ResourceReview" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "text" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceReview_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ResourceReview_rating_check" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE UNIQUE INDEX IF NOT EXISTS "ResourceReview_resourceId_userId_key"
  ON "ResourceReview"("resourceId", "userId");

CREATE INDEX IF NOT EXISTS "ResourceReview_organizationId_idx"
  ON "ResourceReview"("organizationId");

DO $$
BEGIN
  IF to_regclass('public."LibraryResource"') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceReview_resourceId_fkey') THEN
    ALTER TABLE "ResourceReview"
      ADD CONSTRAINT "ResourceReview_resourceId_fkey"
      FOREIGN KEY ("resourceId") REFERENCES "LibraryResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_table THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  IF to_regclass('public."User"') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceReview_userId_fkey') THEN
    ALTER TABLE "ResourceReview"
      ADD CONSTRAINT "ResourceReview_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_table THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;
