import type { Context } from "probot";
import { CHECK_RUN_NAME, type ClaimReportRow } from "./types.js";

export type CheckConclusion =
  | "success"
  | "failure"
  | "neutral"
  | "timed_out"
  | "cancelled"
  | "action_required";

export function resolveCheckConclusion(
  claims: ClaimReportRow[],
  blockMergeOnBroken: boolean,
): CheckConclusion {
  const broken = claims.filter((claim) => claim.status === "broken");
  if (broken.length === 0) {
    return "success";
  }
  // Only fail (and thus optionally block merge via required checks) when the
  // repository owner has enabled blockMergeOnBroken.
  return blockMergeOnBroken ? "failure" : "neutral";
}

export function buildCheckRunOutput(claims: ClaimReportRow[]): {
  title: string;
  summary: string;
} {
  const broken = claims.filter((claim) => claim.status === "broken").length;
  const active = claims.filter((claim) => claim.status === "active").length;
  const untestable = claims.filter(
    (claim) => claim.status === "untestable",
  ).length;

  const title =
    broken === 0
      ? `All ${claims.length} claim(s) holding`
      : `${broken} broken claim(s) of ${claims.length}`;

  const lines = [
    `**active:** ${active} · **broken:** ${broken} · **untestable:** ${untestable}`,
    "",
    "| claim | kind | status |",
    "| --- | --- | --- |",
    ...claims.map(
      (claim) =>
        `| ${claim.statement.replace(/\|/g, "\\|")} | ${claim.kind} | ${claim.status} |`,
    ),
  ];

  return { title, summary: lines.join("\n") };
}

/**
 * Creates a completed Check Run named "Intentry Claims" for the given head
 * SHA. Conclusion is `failure` only when there are broken claims AND the
 * repository has blockMergeOnBroken enabled.
 */
export async function createClaimsCheckRun(
  octokit: Context["octokit"],
  params: {
    owner: string;
    repo: string;
    headSha: string;
    claims: ClaimReportRow[];
    blockMergeOnBroken: boolean;
  },
): Promise<number> {
  const conclusion = resolveCheckConclusion(
    params.claims,
    params.blockMergeOnBroken,
  );
  const output = buildCheckRunOutput(params.claims);

  const response = await octokit.rest.checks.create({
    owner: params.owner,
    repo: params.repo,
    name: CHECK_RUN_NAME,
    head_sha: params.headSha,
    status: "completed",
    conclusion,
    output,
  });

  return response.data.id;
}
