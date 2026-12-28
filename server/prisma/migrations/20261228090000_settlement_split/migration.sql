-- Settlement split: platform fee, PDP cost repayment, asset owner and PDP shares, and payouts to investors' beneficiaries.
ALTER TABLE "Distribution" ADD COLUMN "platformFeePct" DECIMAL(5,2);
ALTER TABLE "Distribution" ADD COLUMN "platformFee" DECIMAL(18,2);
ALTER TABLE "Distribution" ADD COLUMN "pdpCostRepayment" DECIMAL(18,2);
ALTER TABLE "Distribution" ADD COLUMN "ownerPayout" DECIMAL(18,2);
ALTER TABLE "Distribution" ADD COLUMN "pdpProfit" DECIMAL(18,2);

ALTER TABLE "DistributionAllocation" ADD COLUMN "recipientType" TEXT NOT NULL DEFAULT 'INVESTOR';
ALTER TABLE "DistributionAllocation" ADD COLUMN "estateBeneficiaryId" TEXT;
ALTER TABLE "DistributionAllocation" ADD COLUMN "assetEngagementId" TEXT;
CREATE INDEX "DistributionAllocation_estateBeneficiaryId_idx" ON "DistributionAllocation"("estateBeneficiaryId");

ALTER TABLE "PayoutDestination" ADD COLUMN "estateBeneficiaryId" TEXT;
CREATE INDEX "PayoutDestination_estateBeneficiaryId_idx" ON "PayoutDestination"("estateBeneficiaryId");
