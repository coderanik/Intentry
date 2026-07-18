import type { Prisma } from "@intentry/db";
import type { PersistableClaim } from "../extraction/extract-and-filter.js";
import {
  createEmbeddingClientFromEnv,
  type EmbeddingClient,
} from "./embedding-client.js";
import { findDuplicateClaim } from "./dedup.js";

export interface PersistLifecycleResult {
  createdIds: string[];
  superseded: Array<{
    oldClaimId: string;
    newClaimId: string;
    similarity: number;
  }>;
}

/**
 * Persists newly accepted claims with deduplication: overlapping relatedFiles
 * + statement embedding similarity above threshold supersedes the old claim
 * (status=superseded, supersededByClaimId → new id) instead of inserting a twin.
 */
export async function persistClaimsWithDedup(
  claims: PersistableClaim[],
  options: {
    embeddings?: EmbeddingClient;
    similarityThreshold?: number;
  } = {},
): Promise<PersistLifecycleResult> {
  if (claims.length === 0) {
    return { createdIds: [], superseded: [] };
  }

  const { getPrismaClient, ClaimStatus } = await import("@intentry/db");
  const prisma = getPrismaClient();
  const embeddings = options.embeddings ?? createEmbeddingClientFromEnv();
  const repositoryId = claims[0]!.repositoryId;

  const activeClaims = await prisma.claim.findMany({
    where: {
      repositoryId,
      status: {
        in: [ClaimStatus.active, ClaimStatus.broken, ClaimStatus.stale],
      },
    },
    select: {
      id: true,
      statement: true,
      relatedFiles: true,
      status: true,
    },
  });

  const createdIds: string[] = [];
  const superseded: PersistLifecycleResult["superseded"] = [];

  for (const claim of claims) {
    const match = await findDuplicateClaim(
      claim.statement,
      claim.relatedFiles,
      activeClaims,
      embeddings,
      options.similarityThreshold,
    );

    const created = await prisma.claim.create({
      data: {
        repositoryId: claim.repositoryId,
        commitSha: claim.commitSha,
        statement: claim.statement,
        kind: claim.kind,
        falsifiabilityScore: claim.falsifiabilityScore,
        relatedFiles: claim.relatedFiles,
        inputGeneratorSpec: claim.inputGeneratorSpec as Prisma.InputJsonObject,
        assertionSpec: claim.assertionSpec as Prisma.InputJsonObject,
        authoringModel: claim.authoringModel,
        verifierModel: claim.verifierModel,
        status: ClaimStatus.active,
      },
    });
    createdIds.push(created.id);

    // New claim is also a candidate for later drafts in this batch.
    activeClaims.push({
      id: created.id,
      statement: created.statement,
      relatedFiles: created.relatedFiles,
      status: created.status,
    });

    if (match) {
      await prisma.claim.update({
        where: { id: match.existing.id },
        data: {
          status: ClaimStatus.superseded,
          supersededByClaimId: created.id,
        },
      });
      // Drop the superseded claim from the in-memory active set.
      const index = activeClaims.findIndex(
        (row) => row.id === match.existing.id,
      );
      if (index >= 0) {
        activeClaims.splice(index, 1);
      }
      superseded.push({
        oldClaimId: match.existing.id,
        newClaimId: created.id,
        similarity: match.similarity,
      });
    }
  }

  return { createdIds, superseded };
}
