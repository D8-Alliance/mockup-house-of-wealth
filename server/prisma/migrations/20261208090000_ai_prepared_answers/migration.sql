-- Prepared knowledge-base answers: generated once, approved by a second person, served by the chat without the model or credits.
CREATE TABLE "AiPreparedAnswer" (
  "id" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "alternatives" JSONB,
  "answer" TEXT NOT NULL,
  "citations" JSONB NOT NULL,
  "groundingStatus" TEXT NOT NULL,
  "confidence" JSONB,
  "limitations" JSONB,
  "questionEmbeddings" JSONB,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "organisationId" TEXT NOT NULL,
  "countryNodeId" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "sourceRunId" TEXT,
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewComment" TEXT,
  "timesServed" INTEGER NOT NULL DEFAULT 0,
  "lastServedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiPreparedAnswer_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AiPreparedAnswer_status_updatedAt_idx" ON "AiPreparedAnswer"("status", "updatedAt");
CREATE INDEX "AiPreparedAnswer_countryNodeId_status_idx" ON "AiPreparedAnswer"("countryNodeId", "status");
