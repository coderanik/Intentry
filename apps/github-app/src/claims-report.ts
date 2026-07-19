import { getPrismaClient, type Claim } from "@intentry/db";
import type { ClaimReportRow } from "./types.js";

/**
 * Loads claims for a repository (active + broken + untestable) with the
 * latest verification explanation when the claim is broken.
 */
export async function loadClaimReportRows(
  repositoryId: string,
): Promise<ClaimReportRow[]> {
  const prisma = getPrismaClient();
  const claims = await prisma.claim.findMany({
    where: {
      repositoryId,
      status: { in: ["active", "broken", "untestable"] },
    },
    orderBy: { createdAt: "asc" },
    include: {
      verificationRuns: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  return claims.map((claim) => toReportRow(claim));
}

function toReportRow(
  claim: Claim & {
    verificationRuns: Array<{ explanation: string | null }>;
  },
): ClaimReportRow {
  const latest = claim.verificationRuns[0];
  return {
    id: claim.id,
    statement: claim.statement,
    kind: claim.kind,
    status: claim.status,
    explanation:
      claim.status === "broken" ? (latest?.explanation ?? null) : null,
    lastVerifiedAt: claim.lastVerifiedAt,
  };
}
