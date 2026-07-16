-- AlterEnum
ALTER TYPE "ClaimStatus" ADD VALUE 'stale';
ALTER TYPE "ClaimStatus" ADD VALUE 'dismissed';

-- AlterTable
ALTER TABLE "Claim" ADD COLUMN "supersededByClaimId" TEXT;

-- CreateIndex
CREATE INDEX "Claim_supersededByClaimId_idx" ON "Claim"("supersededByClaimId");

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_supersededByClaimId_fkey" FOREIGN KEY ("supersededByClaimId") REFERENCES "Claim"("id") ON DELETE SET NULL ON UPDATE CASCADE;
