import { extractAndFilter } from "@intentry/core";
import { getPrismaClient } from "@intentry/db";
import type { FastifyInstance } from "fastify";
import { CLI_INSTALLATION_ID } from "../cli/constants.js";

const TARGET_LANGUAGES = ["typescript", "python"] as const;

function serializeClaim(claim: {
  id: string;
  statement: string;
  kind: string;
  status: string;
  commitSha: string;
  lastVerifiedAt: Date | null;
  createdAt: Date;
  authoringModel: string;
  verifierModel: string;
  verificationRuns?: Array<{
    id: string;
    result: string;
    explanation: string | null;
    durationMs: number;
    commitSha: string;
    createdAt: Date;
  }>;
}) {
  return {
    id: claim.id,
    statement: claim.statement,
    kind: claim.kind,
    status: claim.status,
    commitSha: claim.commitSha,
    lastVerifiedAt: claim.lastVerifiedAt?.toISOString() ?? null,
    createdAt: claim.createdAt.toISOString(),
    authoringModel: claim.authoringModel,
    verifierModel: claim.verifierModel,
    ...(claim.verificationRuns
      ? {
          latestRun: claim.verificationRuns[0]
            ? {
                id: claim.verificationRuns[0].id,
                result: claim.verificationRuns[0].result,
                explanation: claim.verificationRuns[0].explanation,
                durationMs: claim.verificationRuns[0].durationMs,
                commitSha: claim.verificationRuns[0].commitSha,
                createdAt: claim.verificationRuns[0].createdAt.toISOString(),
              }
            : null,
        }
      : {}),
  };
}

export function registerCliRoutes(app: FastifyInstance): void {
  /**
   * Registers (or reuses) a repository for CLI / non-GitHub use. Rows are keyed
   * under the reserved installation id 0 so they never collide with App installs.
   */
  app.post<{
    Body: {
      owner: string;
      name: string;
      defaultBranch?: string;
      defaultTargetLanguage?: string;
    };
  }>("/cli/repos", async (request, reply) => {
    const owner = request.body?.owner?.trim();
    const name = request.body?.name?.trim();
    if (!owner || !name) {
      return reply
        .code(400)
        .send({ error: "Body must include non-empty owner and name." });
    }

    const defaultBranch = request.body.defaultBranch?.trim() || "main";
    const language = request.body.defaultTargetLanguage?.trim() || "typescript";
    if (!(TARGET_LANGUAGES as readonly string[]).includes(language)) {
      return reply.code(400).send({
        error: `defaultTargetLanguage must be one of: ${TARGET_LANGUAGES.join(", ")}`,
      });
    }

    const prisma = getPrismaClient();
    const repository = await prisma.repository.upsert({
      where: {
        githubInstallationId_owner_name: {
          githubInstallationId: CLI_INSTALLATION_ID,
          owner,
          name,
        },
      },
      create: {
        githubInstallationId: CLI_INSTALLATION_ID,
        owner,
        name,
        defaultBranch,
      },
      update: { defaultBranch },
    });

    return reply.code(201).send({
      repository: {
        id: repository.id,
        owner: repository.owner,
        name: repository.name,
        defaultBranch: repository.defaultBranch,
        createdAt: repository.createdAt.toISOString(),
      },
      defaultTargetLanguage: language,
    });
  });

  app.post<{
    Params: { id: string };
    Body: {
      commitSha: string;
      diff: string;
      commitMessage: string;
      filesChanged: string[];
    };
  }>("/cli/repos/:id/extract", async (request, reply) => {
    const prisma = getPrismaClient();
    const repository = await prisma.repository.findFirst({
      where: {
        id: request.params.id,
        githubInstallationId: CLI_INSTALLATION_ID,
      },
    });
    if (!repository) {
      return reply.code(404).send({ error: "CLI repository not found." });
    }

    const { commitSha, diff, commitMessage, filesChanged } = request.body ?? {};
    if (
      typeof commitSha !== "string" ||
      typeof diff !== "string" ||
      typeof commitMessage !== "string" ||
      !Array.isArray(filesChanged)
    ) {
      return reply.code(400).send({
        error:
          "Body must include commitSha, diff, commitMessage, and filesChanged[].",
      });
    }

    const accepted = await extractAndFilter({
      repositoryId: repository.id,
      commitSha,
      diff,
      commitMessage,
      filesChanged: filesChanged.map(String),
    });

    return {
      repositoryId: repository.id,
      commitSha,
      accepted: accepted.map(({ draft, counterexampleSketch }) => ({
        statement: draft.statement,
        kind: draft.kind,
        falsifiabilityScore: draft.falsifiabilityScore,
        relatedFiles: draft.relatedFiles,
        counterexampleSketch,
      })),
      acceptedCount: accepted.length,
    };
  });

  app.get<{
    Params: { id: string };
    Querystring: { status?: string };
  }>("/cli/repos/:id/claims", async (request, reply) => {
    const prisma = getPrismaClient();
    const repository = await prisma.repository.findFirst({
      where: {
        id: request.params.id,
        githubInstallationId: CLI_INSTALLATION_ID,
      },
    });
    if (!repository) {
      return reply.code(404).send({ error: "CLI repository not found." });
    }

    const status = request.query.status;
    const allowed = [
      "active",
      "broken",
      "untestable",
      "superseded",
      "stale",
      "dismissed",
    ] as const;
    if (
      status !== undefined &&
      !(allowed as readonly string[]).includes(status)
    ) {
      return reply
        .code(400)
        .send({ error: `status must be one of: ${allowed.join(", ")}` });
    }

    const claims = await prisma.claim.findMany({
      where: {
        repositoryId: repository.id,
        ...(status
          ? { status: status as (typeof allowed)[number] }
          : { status: { not: "superseded" } }),
      },
      orderBy: { createdAt: "desc" },
      include: {
        verificationRuns: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    return {
      repository: {
        id: repository.id,
        owner: repository.owner,
        name: repository.name,
      },
      claims: claims.map(serializeClaim),
    };
  });

  app.get<{ Params: { id: string } }>(
    "/cli/repos/:id/report",
    async (request, reply) => {
      const prisma = getPrismaClient();
      const repository = await prisma.repository.findFirst({
        where: {
          id: request.params.id,
          githubInstallationId: CLI_INSTALLATION_ID,
        },
      });
      if (!repository) {
        return reply.code(404).send({ error: "CLI repository not found." });
      }

      const claims = await prisma.claim.findMany({
        where: {
          repositoryId: repository.id,
          status: { in: ["active", "broken", "untestable"] },
        },
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        include: {
          verificationRuns: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      });

      const counts = { active: 0, broken: 0, untestable: 0 };
      for (const claim of claims) {
        if (claim.status === "active") counts.active += 1;
        if (claim.status === "broken") counts.broken += 1;
        if (claim.status === "untestable") counts.untestable += 1;
      }

      return {
        repository: {
          id: repository.id,
          owner: repository.owner,
          name: repository.name,
          fullName: `${repository.owner}/${repository.name}`,
        },
        generatedAt: new Date().toISOString(),
        counts,
        claims: claims.map(serializeClaim),
      };
    },
  );
}
