import type {
  AcceptedClaim,
  ExtractAndFilterInput,
  ExtractAndFilterOptions,
} from "@intentry/core";
import { loadModelConfig } from "@intentry/core";
import type { Repository } from "@intentry/db";
import type { ApplicationFunctionOptions, Context, Probot } from "probot";
import { createClaimsCheckRun } from "./check-run.js";
import { loadClaimReportRows } from "./claims-report.js";
import { extractClaimsForRange, type ExtractFn } from "./extract-on-change.js";
import {
  buildClaimsCommentBody,
  upsertPullRequestComment,
} from "./pr-comment.js";
import {
  enqueueVerificationRun,
  waitForVerificationJob,
  type VerificationJobData,
} from "./queue.js";
import { upsertRepository as defaultUpsertRepository } from "./repositories.js";
import type { RepoRef } from "./types.js";

export interface AppDependencies {
  extractAndFilter?: ExtractFn;
  enqueueVerificationRun?: (data: VerificationJobData) => Promise<string>;
  waitForVerificationJob?: (jobId: string) => Promise<void>;
  loadClaimReportRows?: (
    repositoryId: string,
  ) => Promise<Awaited<ReturnType<typeof loadClaimReportRows>>>;
  upsertRepository?: (ref: RepoRef) => Promise<Repository>;
}

function installationIdFromContext(
  // Webhook payloads carry installation at the top level; Probot's union of
  // every event makes a typed access awkward, so read it defensively.
  context: { payload: Record<string, unknown> },
): number | undefined {
  const installation = context.payload.installation;
  if (
    installation &&
    typeof installation === "object" &&
    "id" in installation &&
    typeof (installation as { id: unknown }).id === "number"
  ) {
    return (installation as { id: number }).id;
  }
  return undefined;
}

function ownerLogin(
  owner: { login: string } | string | null | undefined,
): string | undefined {
  if (!owner) {
    return undefined;
  }
  return typeof owner === "string" ? owner : owner.login;
}

/**
 * Probot application factory. Dependencies are injectable so integration
 * tests can stub extraction, the verification queue, and DB reads without
 * hitting Redis/Postgres/LLMs.
 *
 * Webhook signature verification and `PRIVATE_KEY` loading are handled by
 * Probot itself from `WEBHOOK_SECRET` / `PRIVATE_KEY` / `APP_ID` env vars —
 * never hardcoded in source.
 */
export function createIntentryGitHubApp(deps: AppDependencies = {}) {
  // Fail fast if VERIFIER_MODEL_MAP maps a provider to itself.
  loadModelConfig();

  const extract = deps.extractAndFilter;
  const enqueue = deps.enqueueVerificationRun ?? enqueueVerificationRun;
  const waitForJob = deps.waitForVerificationJob ?? waitForVerificationJob;
  const loadRows = deps.loadClaimReportRows ?? loadClaimReportRows;
  const upsertRepo = deps.upsertRepository ?? defaultUpsertRepository;

  return function intentryGitHubApp(
    app: Probot,
    options: ApplicationFunctionOptions,
  ) {
    app.log.info("Intentry GitHub App loaded");

    // addHandler requires a running Probot Server. Skip quietly when the app
    // is loaded via probot.load() in tests (no HTTP listener).
    try {
      options.addHandler?.((request, response) => {
        if (request.url !== "/intentry/health") {
          return false;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ status: "ok", service: "github-app" }));
        return true;
      });
    } catch {
      app.log.debug("Skipping /intentry/health handler (no server instance)");
    }

    app.on("installation.created", async (context) => {
      const installationId = context.payload.installation.id;
      const repos = context.payload.repositories ?? [];
      for (const repo of repos) {
        const [owner, name] = repo.full_name.split("/");
        if (!owner || !name) {
          continue;
        }
        await upsertRepo({
          installationId,
          owner,
          name,
          defaultBranch: "main",
        });
        context.log.info(
          { owner, name, installationId },
          "Registered repository on installation",
        );
      }
    });

    app.on("installation_repositories.added", async (context) => {
      const installationId = context.payload.installation.id;
      for (const repo of context.payload.repositories_added) {
        const [owner, name] = repo.full_name.split("/");
        if (!owner || !name) {
          continue;
        }
        await upsertRepo({
          installationId,
          owner,
          name,
          defaultBranch: "main",
        });
        context.log.info(
          { owner, name, installationId },
          "Registered repository added to installation",
        );
      }
    });

    app.on("push", async (context) => {
      if (context.payload.deleted) {
        return;
      }
      const installationId = installationIdFromContext(context);
      if (installationId === undefined) {
        return;
      }

      const owner = ownerLogin(context.payload.repository.owner);
      const name = context.payload.repository.name;
      if (!owner) {
        return;
      }
      const repository = await upsertRepo({
        installationId,
        owner,
        name,
        defaultBranch: context.payload.repository.default_branch,
      });

      await extractClaimsForRange({
        octokit: context.octokit,
        owner,
        repo: name,
        base: context.payload.before,
        head: context.payload.after,
        repositoryId: repository.id,
        log: context.log,
        extract,
      });
    });

    app.on(
      ["pull_request.opened", "pull_request.synchronize"],
      async (context) => {
        const installationId = installationIdFromContext(context);
        if (installationId === undefined) {
          return;
        }

        const owner = ownerLogin(context.payload.repository.owner);
        const name = context.payload.repository.name;
        if (!owner) {
          return;
        }
        const pull = context.payload.pull_request;
        const headSha = pull.head.sha;
        const baseSha = pull.base.sha;

        const repository = await upsertRepo({
          installationId,
          owner,
          name,
          defaultBranch: context.payload.repository.default_branch,
        });

        await extractClaimsForRange({
          octokit: context.octokit,
          owner,
          repo: name,
          base: baseSha,
          head: headSha,
          repositoryId: repository.id,
          log: context.log,
          extract,
        });

        await runVerificationAndReport({
          context,
          repository,
          owner,
          name,
          headSha,
          issueNumber: pull.number,
          enqueue,
          waitForJob,
          loadRows,
        });
      },
    );
  };
}

async function runVerificationAndReport(params: {
  context: Context<"pull_request.opened" | "pull_request.synchronize">;
  repository: Repository;
  owner: string;
  name: string;
  headSha: string;
  issueNumber: number;
  enqueue: (data: VerificationJobData) => Promise<string>;
  waitForJob: (jobId: string) => Promise<void>;
  loadRows: (
    repositoryId: string,
  ) => Promise<Awaited<ReturnType<typeof loadClaimReportRows>>>;
}): Promise<void> {
  const {
    context,
    repository,
    owner,
    name,
    headSha,
    issueNumber,
    enqueue,
    waitForJob,
    loadRows,
  } = params;

  const jobId = await enqueue({
    repositoryId: repository.id,
    commitSha: headSha,
  });
  context.log.info(
    { jobId, repositoryId: repository.id, commitSha: headSha },
    "Enqueued verification run",
  );

  try {
    await waitForJob(jobId);
  } catch (error) {
    context.log.warn(
      { err: error, jobId },
      "Verification wait timed out or failed; reporting current claim state",
    );
  }

  const claims = await loadRows(repository.id);
  const body = buildClaimsCommentBody(claims);
  const comment = await upsertPullRequestComment(
    context.octokit,
    owner,
    name,
    issueNumber,
    body,
  );
  context.log.info(
    { action: comment.action, commentId: comment.commentId },
    "Upserted Intentry PR comment",
  );

  const checkRunId = await createClaimsCheckRun(context.octokit, {
    owner,
    repo: name,
    headSha,
    claims,
    blockMergeOnBroken: repository.blockMergeOnBroken,
  });
  context.log.info({ checkRunId }, "Created Intentry Check Run");
}

export type { AcceptedClaim, ExtractAndFilterInput, ExtractAndFilterOptions };

export default createIntentryGitHubApp();
