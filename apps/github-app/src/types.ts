export const COMMENT_MARKER = "<!-- intentry-claims-report -->";
export const CHECK_RUN_NAME = "Intentry Claims";

export interface RepoRef {
  owner: string;
  name: string;
  defaultBranch: string;
  installationId: number | bigint;
}

export interface ChangeContext {
  repositoryId: string;
  commitSha: string;
  diff: string;
  commitMessage: string;
  filesChanged: string[];
}

export interface ClaimReportRow {
  id: string;
  statement: string;
  kind: string;
  status: string;
  explanation: string | null;
  lastVerifiedAt: Date | null;
}
