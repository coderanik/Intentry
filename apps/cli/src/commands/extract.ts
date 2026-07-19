import { apiRequest } from "../api.js";
import { loadConfig } from "../config.js";
import { collectCommitChange, printTable, resolveCommit } from "../git.js";

export interface ExtractOptions {
  commit?: string;
}

export async function runExtract(options: ExtractOptions): Promise<void> {
  const cwd = process.cwd();
  const config = await loadConfig(cwd);
  const commitSha = await resolveCommit(cwd, options.commit ?? "HEAD");
  const change = await collectCommitChange(cwd, commitSha);

  if (change.filesChanged.length === 0) {
    console.log(
      `No files changed in ${commitSha.slice(0, 12)} — nothing to extract.`,
    );
    return;
  }

  const result = await apiRequest<{
    acceptedCount: number;
    accepted: Array<{
      statement: string;
      kind: string;
      falsifiabilityScore: number;
      relatedFiles: string[];
    }>;
  }>(config.apiUrl, "POST", `/cli/repos/${config.repositoryId}/extract`, {
    commitSha: change.commitSha,
    diff: change.diff,
    commitMessage: change.commitMessage,
    filesChanged: change.filesChanged,
  });

  console.log(
    `Extracted ${result.acceptedCount} claim(s) from ${change.commitSha.slice(0, 12)}`,
  );
  if (result.accepted.length === 0) {
    console.log("(none passed falsifiability filtering)");
    return;
  }

  printTable(
    ["kind", "score", "statement"],
    result.accepted.map((claim) => [
      claim.kind,
      claim.falsifiabilityScore.toFixed(2),
      claim.statement,
    ]),
  );
}
