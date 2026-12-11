-- Investment agreements signed on paper: orders placed from now on need the investor's signed copy accepted by Legal
-- before Finance confirms the payment. Older orders keep agreementRequired = false.
ALTER TABLE "InvestmentOrder" ADD COLUMN "agreementRequired" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "InvestmentAgreementCopy" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "countryNodeId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "pdf" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,

    CONSTRAINT "InvestmentAgreementCopy_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InvestmentAgreementCopy_orderId_status_idx" ON "InvestmentAgreementCopy"("orderId", "status");
CREATE INDEX "InvestmentAgreementCopy_countryNodeId_status_uploadedAt_idx" ON "InvestmentAgreementCopy"("countryNodeId", "status", "uploadedAt");
-- One copy waiting for Legal per order.
CREATE UNIQUE INDEX "InvestmentAgreementCopy_one_pending_per_order" ON "InvestmentAgreementCopy"("orderId") WHERE "status" = 'PENDING';

ALTER TABLE "InvestmentAgreementCopy" ADD CONSTRAINT "InvestmentAgreementCopy_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "InvestmentOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
