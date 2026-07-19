import type { Context } from "probot";
import { COMMENT_MARKER, type ClaimReportRow } from "./types.js";

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
}

function formatVerifiedAt(value: Date | null): string {
  if (!value) {
    return "—";
  }
  return value.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Builds the Intentry PR comment body: a marker (for find-and-edit) plus a
 * markdown table of claims.
 */
export function buildClaimsCommentBody(claims: ClaimReportRow[]): string {
  const header = [
    COMMENT_MARKER,
    "",
    "## Intentry claim status",
    "",
    "| claim | kind | status | explanation | last verified |",
    "| --- | --- | --- | --- | --- |",
  ];

  if (claims.length === 0) {
    return [...header, "| _(no active claims yet)_ | — | — | — | — |", ""].join(
      "\n",
    );
  }

  const rows = claims.map((claim) => {
    const explanation =
      claim.status === "broken" && claim.explanation
        ? escapeCell(claim.explanation)
        : "—";
    return `| ${escapeCell(claim.statement)} | ${claim.kind} | ${claim.status} | ${explanation} | ${formatVerifiedAt(claim.lastVerifiedAt)} |`;
  });

  return [...header, ...rows, ""].join("\n");
}

/**
 * Finds an existing Intentry-authored PR comment (by marker) and updates it,
 * or creates a new one. Never opens a fresh comment when one already exists.
 */
export async function upsertPullRequestComment(
  octokit: Context["octokit"],
  owner: string,
  repo: string,
  issueNumber: number,
  body: string,
): Promise<{ action: "created" | "updated"; commentId: number }> {
  const existing = await octokit.paginate(
    octokit.rest.issues.listComments,
    { owner, repo, issue_number: issueNumber, per_page: 100 },
    (response) =>
      response.data.filter((comment) =>
        (comment.body ?? "").includes(COMMENT_MARKER),
      ),
  );

  const prior = existing[0];
  if (prior) {
    await octokit.rest.issues.updateComment({
      owner,
      repo,
      comment_id: prior.id,
      body,
    });
    return { action: "updated", commentId: prior.id };
  }

  const created = await octokit.rest.issues.createComment({
    owner,
    repo,
    issue_number: issueNumber,
    body,
  });
  return { action: "created", commentId: created.data.id };
}
