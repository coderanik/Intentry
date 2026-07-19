import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 32 * 1024 * 1024;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args], {
    maxBuffer: MAX_BUFFER,
  });
  return stdout.trimEnd();
}

export async function resolveRepoIdentity(cwd: string): Promise<{
  owner: string;
  name: string;
  defaultBranch: string;
}> {
  const top = (await git(cwd, ["rev-parse", "--show-toplevel"])).trim();
  const name = top.split(/[/\\]/).pop() || "repo";

  let owner = "local";
  try {
    const remote = (await git(cwd, ["remote", "get-url", "origin"])).trim();
    const match =
      /[:/](?<owner>[^/]+)\/(?<repo>[^/]+?)(?:\.git)?$/.exec(remote) ??
      /github\.com\/(?<owner>[^/]+)\/(?<repo>[^/]+)/.exec(remote);
    if (match?.groups?.owner) {
      owner = match.groups.owner;
    }
    if (match?.groups?.repo) {
      return {
        owner,
        name: match.groups.repo.replace(/\.git$/, ""),
        defaultBranch: await resolveDefaultBranch(cwd),
      };
    }
  } catch {
    // no origin — fall through
  }

  return {
    owner,
    name,
    defaultBranch: await resolveDefaultBranch(cwd),
  };
}

async function resolveDefaultBranch(cwd: string): Promise<string> {
  try {
    const ref = (
      await git(cwd, ["symbolic-ref", "refs/remotes/origin/HEAD"])
    ).trim();
    const parts = ref.split("/");
    return parts[parts.length - 1] || "main";
  } catch {
    try {
      return (await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    } catch {
      return "main";
    }
  }
}

export async function resolveCommit(
  cwd: string,
  rev = "HEAD",
): Promise<string> {
  return (await git(cwd, ["rev-parse", rev])).trim();
}

export async function collectCommitChange(
  cwd: string,
  commitSha: string,
): Promise<{
  commitSha: string;
  commitMessage: string;
  filesChanged: string[];
  diff: string;
}> {
  const fullSha = (await git(cwd, ["rev-parse", commitSha])).trim();
  const commitMessage = (
    await git(cwd, ["log", "-1", "--format=%B", fullSha])
  ).trim();
  const filesChanged = (
    await git(cwd, [
      "diff-tree",
      "--no-commit-id",
      "--name-only",
      "-r",
      fullSha,
    ])
  )
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  let diff: string;
  try {
    diff = await git(cwd, ["show", "--format=", "--patch", fullSha]);
  } catch {
    diff = await git(cwd, ["diff", `${fullSha}^!`]);
  }

  return { commitSha: fullSha, commitMessage, filesChanged, diff };
}

export function pad(value: string, width: number): string {
  if (value.length >= width) return value.slice(0, width - 1) + "…";
  return value + " ".repeat(width - value.length);
}

export function printTable(headers: string[], rows: string[][]): void {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => (row[index] ?? "").length), 4),
  );
  const line = (cells: string[]) =>
    cells.map((cell, index) => pad(cell, widths[index] ?? 4)).join("  ");
  console.log(line(headers));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) {
    console.log(line(row));
  }
}
