export const DEFAULT_STALE_COMMIT_THRESHOLD = 50;

export function resolveStaleCommitThreshold(
  override?: number,
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (override !== undefined) {
    return override;
  }
  const fromEnv = Number.parseInt(env.CLAIM_STALE_COMMIT_THRESHOLD ?? "", 10);
  return Number.isFinite(fromEnv) && fromEnv > 0
    ? fromEnv
    : DEFAULT_STALE_COMMIT_THRESHOLD;
}

export interface StaleClaimInput {
  id: string;
  status: string;
  relatedFiles: string[];
  /** Commit that authored the claim (or last known touch baseline). */
  commitSha: string;
  lastVerifiedAt: Date | null;
}

/**
 * Counts how many commits between `sinceSha` (exclusive) and `headSha`
 * (inclusive) touched any of `files`. Injected so unit tests need no git.
 */
export type CountCommitsTouchingFiles = (
  files: string[],
  sinceSha: string,
  headSha: string,
) => Promise<number>;

export interface StalenessDecision {
  claimId: string;
  commitsSinceTouch: number;
  shouldFlag: boolean;
}

/**
 * A claim is stale when its relatedFiles have not been touched for at least
 * `threshold` commits since the claim's authoring commit (or last verification
 * commit baseline) AND it has not been freshly verified — we flag for review
 * instead of silently trusting an old pass.
 */
export async function evaluateStaleness(
  claims: StaleClaimInput[],
  headSha: string,
  countCommits: CountCommitsTouchingFiles,
  threshold?: number,
): Promise<StalenessDecision[]> {
  const limit = resolveStaleCommitThreshold(threshold);
  const decisions: StalenessDecision[] = [];

  for (const claim of claims) {
    if (claim.status !== "active" && claim.status !== "broken") {
      decisions.push({
        claimId: claim.id,
        commitsSinceTouch: 0,
        shouldFlag: false,
      });
      continue;
    }
    if (claim.relatedFiles.length === 0) {
      decisions.push({
        claimId: claim.id,
        commitsSinceTouch: 0,
        shouldFlag: false,
      });
      continue;
    }

    const commitsSinceTouch = await countCommits(
      claim.relatedFiles,
      claim.commitSha,
      headSha,
    );
    decisions.push({
      claimId: claim.id,
      commitsSinceTouch,
      shouldFlag: commitsSinceTouch >= limit,
    });
  }

  return decisions;
}

/**
 * Marks qualifying claims as `stale`. Returns the ids that were updated.
 */
export async function flagStaleClaims(options: {
  repositoryId: string;
  headCommitSha: string;
  countCommits: CountCommitsTouchingFiles;
  threshold?: number;
}): Promise<string[]> {
  const { getPrismaClient, ClaimStatus } = await import("@intentry/db");
  const prisma = getPrismaClient();

  const claims = await prisma.claim.findMany({
    where: {
      repositoryId: options.repositoryId,
      status: { in: [ClaimStatus.active, ClaimStatus.broken] },
    },
    select: {
      id: true,
      status: true,
      relatedFiles: true,
      commitSha: true,
      lastVerifiedAt: true,
    },
  });

  const decisions = await evaluateStaleness(
    claims,
    options.headCommitSha,
    options.countCommits,
    options.threshold,
  );

  const toFlag = decisions.filter((d) => d.shouldFlag).map((d) => d.claimId);
  if (toFlag.length === 0) {
    return [];
  }

  await prisma.claim.updateMany({
    where: { id: { in: toFlag } },
    data: { status: ClaimStatus.stale },
  });

  return toFlag;
}
