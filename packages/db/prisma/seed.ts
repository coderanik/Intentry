import {
  ClaimKind,
  ClaimStatus,
  PrismaClient,
  VerificationResult,
} from "@prisma/client";

const prisma = new PrismaClient();

const commits = {
  api: "a1b2c3d4e5f6789012345678901234567890abcd",
  cli: "b2c3d4e5f6789012345678901234567890abcde",
  sdk: "c3d4e5f6789012345678901234567890abcdef",
};

async function main() {
  const apiRepository = await prisma.repository.upsert({
    where: {
      githubInstallationId_owner_name: {
        githubInstallationId: 10001n,
        owner: "acme",
        name: "payments-api",
      },
    },
    update: { defaultBranch: "main" },
    create: {
      id: "repo_payments_api",
      githubInstallationId: 10001n,
      owner: "acme",
      name: "payments-api",
      defaultBranch: "main",
    },
  });

  const cliRepository = await prisma.repository.upsert({
    where: {
      githubInstallationId_owner_name: {
        githubInstallationId: 10001n,
        owner: "acme",
        name: "developer-cli",
      },
    },
    update: { defaultBranch: "main" },
    create: {
      id: "repo_developer_cli",
      githubInstallationId: 10001n,
      owner: "acme",
      name: "developer-cli",
      defaultBranch: "main",
    },
  });

  const sdkRepository = await prisma.repository.upsert({
    where: {
      githubInstallationId_owner_name: {
        githubInstallationId: 10002n,
        owner: "northstar",
        name: "typescript-sdk",
      },
    },
    update: { defaultBranch: "trunk" },
    create: {
      id: "repo_typescript_sdk",
      githubInstallationId: 10002n,
      owner: "northstar",
      name: "typescript-sdk",
      defaultBranch: "trunk",
    },
  });

  await prisma.claim.upsert({
    where: { id: "claim_idempotent_refunds" },
    update: {},
    create: {
      id: "claim_idempotent_refunds",
      repositoryId: apiRepository.id,
      commitSha: commits.api,
      statement:
        "Retrying a refund with the same idempotency key never creates a second refund.",
      kind: ClaimKind.idempotence,
      falsifiabilityScore: 0.94,
      relatedFiles: ["src/refunds/create.ts", "src/idempotency/store.ts"],
      inputGeneratorSpec: {
        strategy: "repeat-request",
        attempts: 3,
        vary: ["timing"],
      },
      assertionSpec: { type: "row-count", expected: 1 },
      status: ClaimStatus.active,
      authoringModel: "author-model-dev",
      verifierModel: "verifier-model-dev",
      lastVerifiedAt: new Date("2026-07-18T10:30:00.000Z"),
    },
  });

  await prisma.claim.upsert({
    where: { id: "claim_nonnegative_balance" },
    update: {},
    create: {
      id: "claim_nonnegative_balance",
      repositoryId: apiRepository.id,
      commitSha: commits.api,
      statement:
        "A captured payment can never leave the merchant balance below zero.",
      kind: ClaimKind.invariant,
      falsifiabilityScore: 0.88,
      relatedFiles: ["src/payments/capture.ts", "src/ledger/balance.ts"],
      inputGeneratorSpec: { strategy: "payment-sequence", maxOperations: 20 },
      assertionSpec: { type: "numeric-bound", field: "balance", minimum: 0 },
      status: ClaimStatus.broken,
      authoringModel: "author-model-dev",
      verifierModel: "verifier-model-dev",
      lastVerifiedAt: new Date("2026-07-19T08:15:00.000Z"),
    },
  });

  await prisma.claim.upsert({
    where: { id: "claim_config_precedence" },
    update: {},
    create: {
      id: "claim_config_precedence",
      repositoryId: cliRepository.id,
      commitSha: commits.cli,
      statement:
        "Command-line flags always override environment variables and config files.",
      kind: ClaimKind.ordering,
      falsifiabilityScore: 0.91,
      relatedFiles: ["src/config/resolve.ts"],
      inputGeneratorSpec: {
        strategy: "configuration-matrix",
        sources: ["file", "environment", "flag"],
      },
      assertionSpec: {
        type: "precedence",
        order: ["flag", "environment", "file"],
      },
      status: ClaimStatus.active,
      authoringModel: "author-model-dev",
      verifierModel: "verifier-model-dev",
      lastVerifiedAt: new Date("2026-07-17T16:00:00.000Z"),
    },
  });

  await prisma.claim.upsert({
    where: { id: "claim_retry_boundary" },
    update: {},
    create: {
      id: "claim_retry_boundary",
      repositoryId: sdkRepository.id,
      commitSha: commits.sdk,
      statement:
        "The SDK performs at most three retries for a retryable request.",
      kind: ClaimKind.boundary,
      falsifiabilityScore: 0.86,
      relatedFiles: ["src/http/retry.ts"],
      inputGeneratorSpec: {
        strategy: "fault-injection",
        statusCodes: [429, 503],
      },
      assertionSpec: { type: "call-count", maximum: 4 },
      status: ClaimStatus.active,
      authoringModel: "author-model-dev",
      verifierModel: "verifier-model-dev",
      lastVerifiedAt: new Date("2026-07-19T11:45:00.000Z"),
    },
  });

  const runs = [
    {
      id: "run_refund_1",
      claimId: "claim_idempotent_refunds",
      commitSha: commits.api,
      result: VerificationResult.passed,
      explanation: null,
      durationMs: 1260,
      createdAt: new Date("2026-07-17T10:30:00.000Z"),
    },
    {
      id: "run_refund_2",
      claimId: "claim_idempotent_refunds",
      commitSha: commits.api,
      result: VerificationResult.passed,
      explanation: null,
      durationMs: 1184,
      createdAt: new Date("2026-07-18T10:30:00.000Z"),
    },
    {
      id: "run_balance_1",
      claimId: "claim_nonnegative_balance",
      commitSha: commits.api,
      result: VerificationResult.passed,
      explanation: null,
      durationMs: 2240,
      createdAt: new Date("2026-07-18T08:15:00.000Z"),
    },
    {
      id: "run_balance_2",
      claimId: "claim_nonnegative_balance",
      commitSha: commits.api,
      result: VerificationResult.failed,
      explanation:
        "Two concurrent captures can both observe the same pre-capture balance and overdraw the ledger.",
      durationMs: 2810,
      createdAt: new Date("2026-07-19T08:15:00.000Z"),
    },
    {
      id: "run_config_1",
      claimId: "claim_config_precedence",
      commitSha: commits.cli,
      result: VerificationResult.passed,
      explanation: null,
      durationMs: 640,
      createdAt: new Date("2026-07-17T16:00:00.000Z"),
    },
    {
      id: "run_retry_1",
      claimId: "claim_retry_boundary",
      commitSha: commits.sdk,
      result: VerificationResult.passed,
      explanation: null,
      durationMs: 930,
      createdAt: new Date("2026-07-19T11:45:00.000Z"),
    },
  ];

  for (const run of runs) {
    await prisma.verificationRun.upsert({
      where: { id: run.id },
      update: {},
      create: run,
    });
  }
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
