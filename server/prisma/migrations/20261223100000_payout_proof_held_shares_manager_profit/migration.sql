-- The manager's (mudarib's) share of each profit distribution, recorded (the PDP keeps it).
ALTER TABLE "Distribution" ADD COLUMN "managerProfit" DECIMAL(18,2);

-- A payout is confirmed paid with the bank's proof or a statement line, by a different officer from the one who sent it.
ALTER TABLE "PayoutInstruction" ADD COLUMN "submittedBy" TEXT;
ALTER TABLE "PayoutInstruction" ADD COLUMN "settledBy" TEXT;
ALTER TABLE "PayoutInstruction" ADD COLUMN "settlementProofId" TEXT;
ALTER TABLE "PayoutInstruction" ADD COLUMN "settlementNote" TEXT;

CREATE TABLE "PayoutSettlementProof" (
    "id" TEXT NOT NULL,
    "countryNodeId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fileContent" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayoutSettlementProof_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PayoutSettlementProof_countryNodeId_sha256_idx" ON "PayoutSettlementProof"("countryNodeId", "sha256");
