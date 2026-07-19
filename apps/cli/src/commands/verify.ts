import { loadModelConfig, runVerification } from "@intentry/core";
import { loadConfig } from "../config.js";
import { printTable, resolveCommit } from "../git.js";

export interface VerifyOptions {
  all?: boolean;
  claim?: string;
  commit?: string;
}

export async function runVerify(options: VerifyOptions): Promise<void> {
  loadModelConfig();
  const cwd = process.cwd();
  const config = await loadConfig(cwd);
  const commitSha = await resolveCommit(cwd, options.commit ?? "HEAD");

  if (options.claim && options.all) {
    throw new Error("Use either --claim <id> or --all, not both.");
  }

  const claimIds = options.claim ? [options.claim] : undefined;

  console.log(
    `Verifying ${claimIds ? `claim ${claimIds[0]}` : "active claims"} at ${commitSha.slice(0, 12)} (local, sync)…`,
  );

  const summary = await runVerification(
    { repositoryId: config.repositoryId, commitSha },
    {
      repoPath: cwd,
      claimIds,
      includeInactive: Boolean(options.claim),
    },
  );

  if (summary.outcomes.length === 0) {
    console.log("No matching claims to verify.");
    return;
  }

  printTable(
    ["result", "ms", "claim", "explanation"],
    summary.outcomes.map((outcome) => [
      outcome.result,
      String(outcome.durationMs),
      (outcome.statement ?? outcome.claimId).slice(0, 48),
      (outcome.explanation ?? "—").replace(/\s+/g, " ").slice(0, 60),
    ]),
  );

  const failed = summary.outcomes.filter((o) => o.result === "failed").length;
  const errors = summary.outcomes.filter((o) => o.result === "error").length;
  const passed = summary.outcomes.filter((o) => o.result === "passed").length;
  console.log(`\n${passed} passed · ${failed} failed · ${errors} error(s)`);

  if (failed > 0 || errors > 0) {
    process.exitCode = 1;
  }
}
