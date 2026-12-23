-- Profit distributions take revenue and costs from the project's verified quarterly report, split by pool capital.
ALTER TABLE "Distribution" ADD COLUMN "performanceReportId" TEXT;
ALTER TABLE "Distribution" ADD COLUMN "poolSharePct" DECIMAL(7,4);

-- Pool income needs the bank's proof and a second Settlement Officer's confirmation before it is posted.
CREATE TABLE "PoolIncomeReceipt" (
    "id" TEXT NOT NULL,
    "poolId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "countryNodeId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reference" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fileContent" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "recordedBy" TEXT NOT NULL,
    "confirmedBy" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "rejectedBy" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "ledgerTransactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PoolIncomeReceipt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PoolIncomeReceipt_poolId_status_idx" ON "PoolIncomeReceipt"("poolId", "status");
CREATE INDEX "PoolIncomeReceipt_countryNodeId_status_idx" ON "PoolIncomeReceipt"("countryNodeId", "status");
-- A bank reference is recorded once per pool, unless the earlier record was rejected.
CREATE UNIQUE INDEX "PoolIncomeReceipt_one_open_reference" ON "PoolIncomeReceipt"("poolId", "reference") WHERE "status" <> 'REJECTED';
