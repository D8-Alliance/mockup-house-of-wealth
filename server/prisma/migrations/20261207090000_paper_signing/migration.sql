-- Agreements are signed on paper: a party uploads the signed copy and a Legal Officer checks it.
CREATE TABLE "AgreementSignedCopy" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "fileName" TEXT NOT NULL,
  "pdf" BYTEA NOT NULL,
  "sha256" TEXT NOT NULL,
  "uploadedBy" TEXT NOT NULL,
  "uploadedByName" TEXT NOT NULL,
  "side" TEXT,
  "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedBy" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  CONSTRAINT "AgreementSignedCopy_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AgreementSignedCopy_contractId_status_idx" ON "AgreementSignedCopy"("contractId", "status");
ALTER TABLE "AgreementSignedCopy" ADD CONSTRAINT "AgreementSignedCopy_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The stored signed document is either the accepted paper scan (not sealed) or, for agreements signed before, the sealed e-signed PDF.
ALTER TABLE "SignedAgreementDocument" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'E_SIGNATURE';
ALTER TABLE "SignedAgreementDocument" ALTER COLUMN "sealCertSha256" DROP NOT NULL;
