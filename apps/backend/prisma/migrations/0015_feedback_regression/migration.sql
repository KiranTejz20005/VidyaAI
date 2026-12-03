-- Low-rated tutor answers turned into regression cases (idempotent).

CREATE TABLE IF NOT EXISTS "FeedbackRegressionCase" (
    "id" TEXT NOT NULL,
    "feedbackId" TEXT NOT NULL,
    "organizationId" TEXT,
    "messageId" TEXT NOT NULL,
    "sessionId" TEXT,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "context" JSONB,
    "failureReason" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackRegressionCase_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FeedbackRegressionCase_feedbackId_key"
  ON "FeedbackRegressionCase"("feedbackId");

CREATE INDEX IF NOT EXISTS "FeedbackRegressionCase_organizationId_idx"
  ON "FeedbackRegressionCase"("organizationId");

CREATE INDEX IF NOT EXISTS "FeedbackRegressionCase_messageId_idx"
  ON "FeedbackRegressionCase"("messageId");
