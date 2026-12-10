-- A verified user's request to change the residential address of their approved KYC application.
CREATE TABLE "KycAddressChange" (
    "id" TEXT NOT NULL,
    "requestNumber" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userEmail" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "countryNodeId" TEXT NOT NULL,
    "previousAddress" TEXT NOT NULL,
    "newAddress" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "proofFileName" TEXT NOT NULL,
    "proofMimeType" TEXT NOT NULL,
    "proofFileSize" INTEGER NOT NULL,
    "proofContent" BYTEA NOT NULL,
    "proofSha256" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "reviewComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KycAddressChange_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "KycAddressChange_requestNumber_key" ON "KycAddressChange"("requestNumber");
CREATE INDEX "KycAddressChange_userId_createdAt_idx" ON "KycAddressChange"("userId", "createdAt");
CREATE INDEX "KycAddressChange_countryNodeId_status_createdAt_idx" ON "KycAddressChange"("countryNodeId", "status", "createdAt");
-- One request awaiting review per user.
CREATE UNIQUE INDEX "KycAddressChange_userId_pending_key" ON "KycAddressChange"("userId") WHERE "status" = 'PENDING';

ALTER TABLE "KycAddressChange" ADD CONSTRAINT "KycAddressChange_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "KycApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
