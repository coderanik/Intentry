import { apiRequest } from "../api.js";
import { loadConfig } from "../config.js";

interface ReportPayload {
  repository: { fullName: string; id: string };
  generatedAt: string;
  counts: { active: number; broken: number; untestable: number };
  claims: Array<{
    id: string;
    statement: string;
    kind: string;
    status: string;
    lastVerifiedAt: string | null;
    latestRun: {
      result: string;
      explanation: string | null;
      createdAt: string;
    } | null;
  }>;
}

export async function runReport(): Promise<void> {
  const config = await loadConfig();
  const report = await apiRequest<ReportPayload>(
    config.apiUrl,
    "GET",
    `/cli/repos/${config.repositoryId}/report`,
  );

  const lines: string[] = [
    `# Intentry claim report — ${report.repository.fullName}`,
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `| Status | Count |`,
    `| --- | ---: |`,
    `| active | ${report.counts.active} |`,
    `| broken | ${report.counts.broken} |`,
    `| untestable | ${report.counts.untestable} |`,
    "",
    `| Claim | Kind | Status | Last verified | Notes |`,
    `| --- | --- | --- | --- | --- |`,
  ];

  for (const claim of report.claims) {
    const notes =
      claim.status === "broken" && claim.latestRun?.explanation
        ? claim.latestRun.explanation.replace(/\|/g, "\\|").replace(/\n/g, " ")
        : "—";
    const verified = claim.lastVerifiedAt ?? "—";
    lines.push(
      `| ${claim.statement.replace(/\|/g, "\\|")} | ${claim.kind} | ${claim.status} | ${verified} | ${notes} |`,
    );
  }

  if (report.claims.length === 0) {
    lines.push(`| _(no claims)_ | — | — | — | — |`);
  }

  lines.push("");
  console.log(lines.join("\n"));
}
