import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const GIT_MAX_BUFFER = 32 * 1024 * 1024;

export function resolveRepoPath(
  repository: { owner: string; name: string },
  env: NodeJS.ProcessEnv = process.env,
): string {
  const root = env.REPOS_ROOT ?? join(homedir(), ".intentry", "repos");
  return join(root, repository.owner, repository.name);
}

async function git(repoPath: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", repoPath, ...args], {
    maxBuffer: GIT_MAX_BUFFER,
  });
  return stdout;
}

export async function resolveHeadCommit(repoPath: string): Promise<string> {
  return (await git(repoPath, ["rev-parse", "HEAD"])).trim();
}

export async function createWorktree(
  repoPath: string,
  commitSha: string,
): Promise<string> {
  if (!existsSync(join(repoPath, ".git"))) {
    throw new Error(
      `No git checkout found at ${repoPath}. Clone the repository there (or set REPOS_ROOT) before verifying.`,
    );
  }

  const worktreeDir = await mkdtemp(join(tmpdir(), "intentry-verify-"));
  await git(repoPath, ["worktree", "add", "--detach", worktreeDir, commitSha]);

  for (const linkName of ["node_modules", ".venv"]) {
    const source = join(repoPath, linkName);
    const target = join(worktreeDir, linkName);
    if (existsSync(source) && !existsSync(target)) {
      await symlink(source, target, "dir");
    }
  }

  return worktreeDir;
}

export async function removeWorktree(
  repoPath: string,
  worktreeDir: string,
): Promise<void> {
  try {
    await git(repoPath, ["worktree", "remove", "--force", worktreeDir]);
  } catch {
    // Fall through to plain removal.
  }
  await rm(worktreeDir, { recursive: true, force: true });
}

export async function diffBetweenCommits(
  repoPath: string,
  fromSha: string,
  toSha: string,
  maxChars = 8000,
): Promise<string> {
  try {
    const diff = await git(repoPath, ["diff", `${fromSha}..${toSha}`]);
    return diff.length > maxChars
      ? `${diff.slice(0, maxChars)}\n... (diff truncated)`
      : diff;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return `(unable to compute diff between ${fromSha} and ${toSha}: ${message})`;
  }
}

export async function showCommitDiff(
  repoPath: string,
  commitSha: string,
  maxChars = 20_000,
): Promise<string> {
  const diff = await git(repoPath, [
    "show",
    "--format=fuller",
    "--stat",
    "--patch",
    commitSha,
  ]);
  return diff.length > maxChars
    ? `${diff.slice(0, maxChars)}\n... (diff truncated)`
    : diff;
}
