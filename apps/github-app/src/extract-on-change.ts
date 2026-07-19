import {
  extractAndFilter,
  type ExtractAndFilterInput,
  type ExtractAndFilterOptions,
  type AcceptedClaim,
} from "@intentry/core";
import type { Logger } from "probot";
import { fetchCompare } from "./github-diff.js";
import type { Context } from "probot";

export type ExtractFn = (
  input: ExtractAndFilterInput,
  options?: ExtractAndFilterOptions,
) => Promise<AcceptedClaim[]>;

/**
 * Resolves the diff for a base...head range and runs claim extraction +
 * falsifiability filtering, persisting survivors for the repository.
 */
export async function extractClaimsForRange(params: {
  octokit: Context["octokit"];
  owner: string;
  repo: string;
  base: string;
  head: string;
  repositoryId: string;
  log: Logger;
  extract?: ExtractFn;
}): Promise<AcceptedClaim[]> {
  const compare = await fetchCompare(
    params.octokit,
    params.owner,
    params.repo,
    params.base,
    params.head,
  );

  if (!compare || compare.filesChanged.length === 0) {
    params.log.info(
      { base: params.base, head: params.head },
      "Skipping claim extraction: empty or unavailable compare",
    );
    return [];
  }

  const extract = params.extract ?? extractAndFilter;
  const accepted = await extract({
    repositoryId: params.repositoryId,
    commitSha: compare.commitSha,
    diff: compare.diff,
    commitMessage: compare.commitMessage,
    filesChanged: compare.filesChanged,
  });

  params.log.info(
    {
      repositoryId: params.repositoryId,
      commitSha: compare.commitSha,
      accepted: accepted.length,
      files: compare.filesChanged.length,
    },
    "Claim extraction complete",
  );

  return accepted;
}
