DROP TABLE "Workspace";

CREATE TYPE "ClaimKind" AS ENUM (
    'invariant',
    'boundary',
    'ordering',
    'idempotence'
);

CREATE TYPE "ClaimStatus" AS ENUM (
    'active',
    'broken',
    'untestable',
    'superseded'
);

CREATE TYPE "VerificationResult" AS ENUM (
    'passed',
    'failed',
    'error'
);

CREATE TABLE "Repository" (
    "id" TEXT NOT NULL,
    "githubInstallationId" BIGINT NOT NULL,
    "owner" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultBranch" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Repository_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Claim" (
    "id" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "commitSha" VARCHAR(40) NOT NULL,
    "statement" TEXT NOT NULL,
    "kind" "ClaimKind" NOT NULL,
    "falsifiabilityScore" DOUBLE PRECISION NOT NULL,
    "relatedFiles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "inputGeneratorSpec" JSONB NOT NULL,
    "assertionSpec" JSONB NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'active',
    "authoringModel" TEXT NOT NULL,
    "verifierModel" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastVerifiedAt" TIMESTAMPTZ(3),
    CONSTRAINT "Claim_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VerificationRun" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "commitSha" VARCHAR(40) NOT NULL,
    "result" "VerificationResult" NOT NULL,
    "explanation" TEXT,
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VerificationRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Repository_githubInstallationId_owner_name_key"
    ON "Repository"("githubInstallationId", "owner", "name");

CREATE INDEX "Claim_repositoryId_status_idx"
    ON "Claim"("repositoryId", "status");

CREATE INDEX "VerificationRun_claimId_createdAt_idx"
    ON "VerificationRun"("claimId", "createdAt");

ALTER TABLE "Claim"
    ADD CONSTRAINT "Claim_repositoryId_fkey"
    FOREIGN KEY ("repositoryId") REFERENCES "Repository"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VerificationRun"
    ADD CONSTRAINT "VerificationRun_claimId_fkey"
    FOREIGN KEY ("claimId") REFERENCES "Claim"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- These tables are server-managed. RLS prevents accidental exposure through
-- Supabase's Data API until explicit policies are added.
ALTER TABLE "Repository" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Claim" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VerificationRun" ENABLE ROW LEVEL SECURITY;
