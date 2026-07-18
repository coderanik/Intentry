import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CountCommitsTouchingFiles } from "../lifecycle/staleness.js";

const execFileAsync = promisify(execFile);

/**
 * Git-backed counter: how many commits after `sinceSha` up to `headSha` touched
 * any of `files`.
 */
export function createGitCommitTouchCounter(
  repoPath: string,
): CountCommitsTouchingFiles {
  return async (files, sinceSha, headSha) => {
    if (files.length === 0 || sinceSha === headSha) {
      return 0;
    }
    try {
      const { stdout } = await execFileAsync(
        "git",
        [
          "-C",
          repoPath,
          "rev-list",
          "--count",
          `${sinceSha}..${headSha}`,
          "--",
          ...files,
        ],
        { maxBuffer: 2 * 1024 * 1024 },
      );
      const count = Number.parseInt(stdout.trim(), 10);
      return Number.isFinite(count) ? count : 0;
    } catch {
      return 0;
    }
  };
}
