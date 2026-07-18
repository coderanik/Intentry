import {
  ClaimStatus,
  VerificationResult,
  getPrismaClient,
  type Claim,
  type PrismaClient,
} from "@intentry/db";
import { compileClaim } from "../compile/compile-claim.js";
import type { TargetLanguage } from "../compile/compiled-test.js";
import { createGitCommitTouchCounter } from "../lifecycle/git-touch-counter.js";
import { flagStaleClaims } from "../lifecycle/staleness.js";
import { explainFailure } from "../verification/explain-failure.js";
import { createVerifierClient } from "../verification/model-routing.js";
import { executeCompiledTest, testTimeoutMs } from "./execute.js";
import {
  createWorktree,
  diffBetweenCommits,
  removeWorktree,
  resolveRepoPath,
} from "./worktree.js";

export interface VerificationJobData {
  repositoryId: string;
  commitSha: string;
}

export interface ClaimVerificationOutcome {
  claimId: string;
  statement?: string;
  result: "passed" | "failed" | "error";
  durationMs: number;
  explanation?: string | null;
}

export interface VerificationSummary {
  repositoryId: string;
  commitSha: string;
  outcomes: ClaimVerificationOutcome[];
  staleFlagged?: string[];
}

export interface RunVerificationOptions {
  /** Override checkout root (CLI uses process.cwd()). */
  repoPath?: string;
  /** When set, only these claim ids are verified. */
  claimIds?: string[];
  /** When true, include broken/untestable claims matching claimIds. */
  includeInactive?: boolean;
  /** Skip the pre-verify staleness sweep. */
  skipStalenessCheck?: boolean;
}

const FAILING_OUTPUT_MAX_CHARS = 4000;

/** Statuses that still participate in automatic verification. */
const VERIFIABLE_STATUSES = [ClaimStatus.active, ClaimStatus.stale] as const;

function tail(text: string, maxChars: number): string {
  return text.length > maxChars
    ? `... (truncated)\n${text.slice(-maxChars)}`
    : text;
}

function detectTargetLanguage(relatedFiles: string[]): TargetLanguage {
  return relatedFiles.some((file) => file.endsWith(".py"))
    ? "python"
    : "typescript";
}

/**
 * Synchronously verifies claims against a commit: compiles each to a property
 * test, runs it in a sandboxed worktree, persists VerificationRun rows, and
 * updates Claim.status. Used by the BullMQ worker and the CLI (local, no queue).
 *
 * Dismissed and superseded claims are never verified. Stale claims are included
 * so a fresh pass can clear the review flag.
 */
export async function runVerification(
  data: VerificationJobData,
  options: RunVerificationOptions = {},
): Promise<VerificationSummary> {
  const prisma = getPrismaClient();
  const repository = await prisma.repository.findUniqueOrThrow({
    where: { id: data.repositoryId },
  });

  const repoPath = options.repoPath ?? resolveRepoPath(repository);

  let staleFlagged: string[] = [];
  if (!options.skipStalenessCheck) {
    staleFlagged = await flagStaleClaims({
      repositoryId: repository.id,
      headCommitSha: data.commitSha,
      countCommits: createGitCommitTouchCounter(repoPath),
    });
  }

  const claims = await prisma.claim.findMany({
    where: {
      repositoryId: repository.id,
      ...(options.claimIds && options.claimIds.length > 0
        ? {
            id: { in: options.claimIds },
            status: options.includeInactive
              ? { notIn: [ClaimStatus.dismissed, ClaimStatus.superseded] }
              : { in: [...VERIFIABLE_STATUSES] },
          }
        : { status: { in: [...VERIFIABLE_STATUSES] } }),
    },
    orderBy: { createdAt: "asc" },
  });

  const summary: VerificationSummary = {
    repositoryId: repository.id,
    commitSha: data.commitSha,
    outcomes: [],
    staleFlagged,
  };
  if (claims.length === 0) {
    return summary;
  }

  const worktreeDir = await createWorktree(repoPath, data.commitSha);
  try {
    for (const claim of claims) {
      const outcome = await verifyClaim(prisma, claim, {
        repoPath,
        worktreeDir,
        commitSha: data.commitSha,
      });
      summary.outcomes.push({ ...outcome, statement: claim.statement });
    }
  } finally {
    await removeWorktree(repoPath, worktreeDir);
  }

  return summary;
}

async function verifyClaim(
  prisma: PrismaClient,
  claim: Claim,
  context: { repoPath: string; worktreeDir: string; commitSha: string },
): Promise<ClaimVerificationOutcome> {
  const startedAt = Date.now();

  const recordRun = async (
    result: VerificationResult,
    explanation: string | null,
  ): Promise<number> => {
    const durationMs = Date.now() - startedAt;
    await prisma.verificationRun.create({
      data: {
        claimId: claim.id,
        commitSha: context.commitSha,
        result,
        explanation,
        durationMs,
      },
    });
    return durationMs;
  };

  const compiled = compileClaim(
    claim,
    detectTargetLanguage(claim.relatedFiles),
  );

  if (compiled.status === "untestable") {
    const durationMs = await recordRun(
      VerificationResult.error,
      `Untestable: ${compiled.reason}`,
    );
    await prisma.claim.update({
      where: { id: claim.id },
      data: { status: ClaimStatus.untestable },
    });
    return {
      claimId: claim.id,
      result: "error",
      durationMs,
      explanation: `Untestable: ${compiled.reason}`,
    };
  }

  const execution = await executeCompiledTest(
    context.worktreeDir,
    compiled,
    testTimeoutMs(),
  );

  if (execution.outcome === "passed") {
    const durationMs = await recordRun(VerificationResult.passed, null);
    await prisma.claim.update({
      where: { id: claim.id },
      data: { status: ClaimStatus.active, lastVerifiedAt: new Date() },
    });
    return {
      claimId: claim.id,
      result: "passed",
      durationMs,
      explanation: null,
    };
  }

  if (execution.outcome === "error") {
    const explanation = tail(execution.output, FAILING_OUTPUT_MAX_CHARS);
    const durationMs = await recordRun(VerificationResult.error, explanation);
    return { claimId: claim.id, result: "error", durationMs, explanation };
  }

  const { explanation, verifierModel } = await explainWithAdversary(
    claim,
    execution.output,
    context,
  );
  const durationMs = await recordRun(VerificationResult.failed, explanation);
  await prisma.claim.update({
    where: { id: claim.id },
    data: {
      status: ClaimStatus.broken,
      lastVerifiedAt: new Date(),
      verifierModel,
    },
  });
  return { claimId: claim.id, result: "failed", durationMs, explanation };
}

async function explainWithAdversary(
  claim: Claim,
  failingOutput: string,
  context: { repoPath: string; commitSha: string },
): Promise<{ explanation: string; verifierModel: string }> {
  const diff = await diffBetweenCommits(
    context.repoPath,
    claim.commitSha,
    context.commitSha,
  );

  try {
    const verifier = createVerifierClient(claim.authoringModel);
    const explanation = await explainFailure(
      {
        statement: claim.statement,
        failingOutput: tail(failingOutput, FAILING_OUTPUT_MAX_CHARS),
        diff,
      },
      verifier,
    );
    return { explanation, verifierModel: verifier.model };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      explanation: `Adversarial verifier unavailable (${message}). Raw failing output:\n${tail(failingOutput, 1500)}`,
      verifierModel: claim.verifierModel,
    };
  }
}
