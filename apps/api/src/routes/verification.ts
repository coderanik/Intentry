import { getPrismaClient } from "@intentry/db";
import type { FastifyInstance } from "fastify";
import { enqueueVerificationRun } from "../queue.js";
import {
  resolveHeadCommit,
  resolveRepoPath,
} from "../verification/repo-checkout.js";

const SHA_PATTERN = /^[0-9a-f]{7,40}$/i;

export function registerVerificationRoutes(app: FastifyInstance): void {
  app.post<{
    Params: { id: string };
    Body: { commitSha?: string } | null;
  }>("/repos/:id/verify", async (request, reply) => {
    const repository = await getPrismaClient().repository.findUnique({
      where: { id: request.params.id },
    });
    if (!repository) {
      return reply
        .code(404)
        .send({ error: `Repository ${request.params.id} not found.` });
    }

    let commitSha = request.body?.commitSha;
    if (commitSha === undefined) {
      try {
        commitSha = await resolveHeadCommit(resolveRepoPath(repository));
      } catch {
        return reply.code(400).send({
          error:
            'commitSha missing and HEAD could not be resolved from the local checkout. Pass { "commitSha": "..." } in the body.',
        });
      }
    }
    if (!SHA_PATTERN.test(commitSha)) {
      return reply
        .code(400)
        .send({ error: "commitSha must be a 7-40 character hex string." });
    }

    const jobId = await enqueueVerificationRun({
      repositoryId: repository.id,
      commitSha,
    });
    return reply.code(202).send({
      jobId,
      repositoryId: repository.id,
      commitSha,
      queue: "verification-runs",
    });
  });
}
