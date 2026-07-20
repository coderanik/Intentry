export type ClaimStatus =
  "active" | "broken" | "untestable" | "superseded" | "stale" | "dismissed";
export type VerificationResult = "passed" | "failed" | "error";

export interface RepoSummary {
  id: string;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  blockMergeOnBroken: boolean;
  createdAt: string;
  githubInstallationId: string;
  claimCounts: {
    active: number;
    broken: number;
    untestable: number;
    stale?: number;
  };
  lastVerificationAt: string | null;
}

export interface ClaimListItem {
  id: string;
  statement: string;
  kind: string;
  status: ClaimStatus;
  commitSha: string;
  lastVerifiedAt: string | null;
  createdAt: string;
  trend: VerificationResult[];
}

export interface ClaimDetailResponse {
  repository: {
    id: string;
    owner: string;
    name: string;
    fullName: string;
  };
  claim: {
    id: string;
    statement: string;
    kind: string;
    status: ClaimStatus;
    commitSha: string;
    falsifiabilityScore: number;
    relatedFiles: string[];
    authoringModel: string;
    verifierModel: string;
    supersededByClaimId?: string | null;
    createdAt: string;
    lastVerifiedAt: string | null;
  };
  compiledTest:
    | { language: string; fileName: string; code: string }
    | { status: "untestable"; reason: string };
  authoringDiff: string;
  verificationRuns: Array<{
    id: string;
    commitSha: string;
    result: VerificationResult;
    explanation: string | null;
    durationMs: number;
    createdAt: string;
  }>;
}

function apiBaseUrl(): string {
  return process.env.API_URL ?? "http://localhost:3001";
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(
  path: string,
  accessToken: string,
): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) detail = body.error;
    } catch {
      // ignore
    }
    throw new ApiError(detail, response.status);
  }

  return (await response.json()) as T;
}

export async function apiPost<T>(
  path: string,
  accessToken: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });

  if (!response.ok) {
    let detail = response.statusText;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) detail = payload.error;
    } catch {
      // ignore
    }
    throw new ApiError(detail, response.status);
  }

  return (await response.json()) as T;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Never";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "—";
  const deltaSec = Math.round((Date.now() - then) / 1000);
  if (deltaSec < 60) return "just now";
  if (deltaSec < 3600) return `${Math.floor(deltaSec / 60)}m ago`;
  if (deltaSec < 86400) return `${Math.floor(deltaSec / 3600)}h ago`;
  if (deltaSec < 86400 * 14) return `${Math.floor(deltaSec / 86400)}d ago`;
  return new Date(then).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}
