import { compileClaim, type TargetLanguage } from "@intentry/core";
import { getPrismaClient } from "@intentry/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  bearerTokenFromRequest,
  resolveAccessibleInstallationIds,
} from "../auth/github-installations.js";
import {
  diffBetweenCommits,
  resolveRepoPath,
  showCommitDiff,
} from "../verification/repo-checkout.js";

const SPARKLINE_LIMIT = 20;

async function requireInstallations(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<bigint[] | null> {
  const token = bearerTokenFromRequest(request.headers.authorization);
  if (!token) {
    await reply
      .code(401)
      .send({ error: "Missing Bearer GitHub access token." });
    return null;
  }
  try {
    return await resolveAccessibleInstallationIds(token);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await reply.code(401).send({ error: `GitHub auth failed: ${message}` });
    return null;
  }
}

function detectTargetLanguage(relatedFiles: string[]): TargetLanguage {
  return relatedFiles.some((file) => file.endsWith(".py"))
    ? "python"
    : "typescript";
}

function serializeRepo(repo: {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  blockMergeOnBroken: boolean;
  createdAt: Date;
  githubInstallationId: bigint;
}) {
  return {
    id: repo.id,
    owner: repo.owner,
    name: repo.name,
    fullName: `${repo.owner}/${repo.name}`,
    defaultBranch: repo.defaultBranch,
    blockMergeOnBroken: repo.blockMergeOnBroken,
    createdAt: repo.createdAt.toISOString(),
    githubInstallationId: repo.githubInstallationId.toString(),
  };
}

export function registerDashboardRoutes(app: FastifyInstance): void {
  app.get("/dashboard/repos", async (request, reply) => {
    const installationIds = await requireInstallations(request, reply);
    if (!installationIds) {
      return;
    }

    if (installationIds.length === 0) {
      return { repos: [] };
    }

    const prisma = getPrismaClient();
    const repos = await prisma.repository.findMany({
      where: { githubInstallationId: { in: installationIds } },
      orderBy: [{ owner: "asc" }, { name: "asc" }],
      include: {
        claims: {
          where: {
            status: { in: ["active", "broken", "untestable", "stale"] },
          },
          select: {
            status: true,
            lastVerifiedAt: true,
            verificationRuns: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { createdAt: true },
            },
          },
        },
      },
    });

    return {
      repos: repos.map((repo) => {
        const counts = { active: 0, broken: 0, untestable: 0, stale: 0 };
        let lastVerificationAt: string | null = null;

        for (const claim of repo.claims) {
          if (claim.status === "active") counts.active += 1;
          if (claim.status === "broken") counts.broken += 1;
          if (claim.status === "untestable") counts.untestable += 1;
          if (claim.status === "stale") counts.stale += 1;

          const candidates = [
            claim.lastVerifiedAt?.getTime(),
            claim.verificationRuns[0]?.createdAt.getTime(),
          ].filter((value): value is number => value !== undefined);

          for (const ts of candidates) {
            if (
              lastVerificationAt === null ||
              ts > Date.parse(lastVerificationAt)
            ) {
              lastVerificationAt = new Date(ts).toISOString();
            }
          }
        }

        return {
          ...serializeRepo(repo),
          claimCounts: counts,
          lastVerificationAt,
        };
      }),
    };
  });

  app.get<{
    Params: { id: string };
    Querystring: { status?: string };
  }>("/dashboard/repos/:id", async (request, reply) => {
    const installationIds = await requireInstallations(request, reply);
    if (!installationIds) {
      return;
    }

    const statusFilter = request.query.status;
    const allowedStatuses = [
      "active",
      "broken",
      "untestable",
      "superseded",
      "stale",
      "dismissed",
    ] as const;
    const status =
      statusFilter &&
      (allowedStatuses as readonly string[]).includes(statusFilter)
        ? (statusFilter as (typeof allowedStatuses)[number])
        : undefined;

    const prisma = getPrismaClient();
    const repo = await prisma.repository.findFirst({
      where: {
        id: request.params.id,
        githubInstallationId: { in: installationIds },
      },
    });

    if (!repo) {
      return reply.code(404).send({ error: "Repository not found." });
    }

    const claims = await prisma.claim.findMany({
      where: {
        repositoryId: repo.id,
        ...(status
          ? { status }
          : { status: { notIn: ["superseded", "dismissed"] } }),
      },
      orderBy: { createdAt: "desc" },
      include: {
        verificationRuns: {
          orderBy: { createdAt: "asc" },
          take: SPARKLINE_LIMIT,
          select: { result: true, createdAt: true },
        },
      },
    });

    return {
      repository: serializeRepo(repo),
      claims: claims.map((claim) => ({
        id: claim.id,
        statement: claim.statement,
        kind: claim.kind,
        status: claim.status,
        commitSha: claim.commitSha,
        lastVerifiedAt: claim.lastVerifiedAt?.toISOString() ?? null,
        createdAt: claim.createdAt.toISOString(),
        trend: claim.verificationRuns.map((run) => run.result),
      })),
    };
  });

  app.get<{
    Params: { id: string; claimId: string };
  }>("/dashboard/repos/:id/claims/:claimId", async (request, reply) => {
    const installationIds = await requireInstallations(request, reply);
    if (!installationIds) {
      return;
    }

    const prisma = getPrismaClient();
    const repo = await prisma.repository.findFirst({
      where: {
        id: request.params.id,
        githubInstallationId: { in: installationIds },
      },
    });
    if (!repo) {
      return reply.code(404).send({ error: "Repository not found." });
    }

    const claim = await prisma.claim.findFirst({
      where: { id: request.params.claimId, repositoryId: repo.id },
      include: {
        verificationRuns: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!claim) {
      return reply.code(404).send({ error: "Claim not found." });
    }

    const compiled = compileClaim(
      claim,
      detectTargetLanguage(claim.relatedFiles),
    );

    const repoPath = resolveRepoPath(repo);
    let authoringDiff: string;
    try {
      authoringDiff = await showCommitDiff(repoPath, claim.commitSha);
    } catch {
      authoringDiff = await diffBetweenCommits(
        repoPath,
        `${claim.commitSha}^`,
        claim.commitSha,
        20_000,
      );
    }

    return {
      repository: serializeRepo(repo),
      claim: {
        id: claim.id,
        statement: claim.statement,
        kind: claim.kind,
        status: claim.status,
        commitSha: claim.commitSha,
        falsifiabilityScore: claim.falsifiabilityScore,
        relatedFiles: claim.relatedFiles,
        authoringModel: claim.authoringModel,
        verifierModel: claim.verifierModel,
        supersededByClaimId: claim.supersededByClaimId,
        createdAt: claim.createdAt.toISOString(),
        lastVerifiedAt: claim.lastVerifiedAt?.toISOString() ?? null,
        inputGeneratorSpec: claim.inputGeneratorSpec,
        assertionSpec: claim.assertionSpec,
      },
      compiledTest:
        compiled.status === "compiled"
          ? {
              language: compiled.language,
              fileName: compiled.fileName,
              code: compiled.code,
            }
          : { status: "untestable" as const, reason: compiled.reason },
      authoringDiff,
      verificationRuns: claim.verificationRuns.map((run) => ({
        id: run.id,
        commitSha: run.commitSha,
        result: run.result,
        explanation: run.explanation,
        durationMs: run.durationMs,
        createdAt: run.createdAt.toISOString(),
      })),
    };
  });

  app.post<{
    Params: { id: string; claimId: string };
  }>("/dashboard/repos/:id/claims/:claimId/dismiss", async (request, reply) => {
    const installationIds = await requireInstallations(request, reply);
    if (!installationIds) {
      return;
    }

    const prisma = getPrismaClient();
    const repo = await prisma.repository.findFirst({
      where: {
        id: request.params.id,
        githubInstallationId: { in: installationIds },
      },
    });
    if (!repo) {
      return reply.code(404).send({ error: "Repository not found." });
    }

    const claim = await prisma.claim.findFirst({
      where: { id: request.params.claimId, repositoryId: repo.id },
    });
    if (!claim) {
      return reply.code(404).send({ error: "Claim not found." });
    }

    const { dismissClaim } = await import("@intentry/core");
    const result = await dismissClaim(claim.id);
    return reply.code(200).send(result);
  });
}
