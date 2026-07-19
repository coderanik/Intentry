import type { Context } from "probot";

export interface CompareResult {
  commitSha: string;
  commitMessage: string;
  filesChanged: string[];
  diff: string;
}

const EMPTY_SHA = /^0+$/;

/**
 * Fetches the commit range diff via the GitHub compare API and flattens it
 * into the inputs claim extraction expects.
 */
export async function fetchCompare(
  octokit: Context["octokit"],
  owner: string,
  repo: string,
  base: string,
  head: string,
): Promise<CompareResult | null> {
  if (!base || EMPTY_SHA.test(base) || base === head) {
    // Brand-new branch / force-push with no useful parent — fall back to a
    // single-commit compare against the empty tree is not available here; skip.
    return null;
  }

  const comparison = await octokit.rest.repos.compareCommitsWithBasehead({
    owner,
    repo,
    basehead: `${base}...${head}`,
  });

  const files = comparison.data.files ?? [];
  const filesChanged = files
    .map((file) => file.filename)
    .filter((name): name is string => Boolean(name));

  const patches = files
    .map((file) => {
      if (!file.patch) {
        return `diff --git a/${file.filename} b/${file.filename}\n`;
      }
      return `diff --git a/${file.filename} b/${file.filename}\n${file.patch}`;
    })
    .join("\n\n");

  const headCommit = comparison.data.commits.at(-1);
  const commitMessage =
    headCommit?.commit.message ??
    comparison.data.merge_base_commit.commit.message ??
    "";

  return {
    commitSha: head,
    commitMessage,
    filesChanged,
    diff: patches,
  };
}
