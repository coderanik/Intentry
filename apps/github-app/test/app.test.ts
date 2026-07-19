import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Repository } from "@intentry/db";
import nock from "nock";
import { Probot, ProbotOctokit } from "probot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIntentryGitHubApp } from "../src/app.js";
import { COMMENT_MARKER } from "../src/types.js";
import { buildClaimsCommentBody } from "../src/pr-comment.js";
import { resolveCheckConclusion } from "../src/check-run.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const privateKey = readFileSync(
  join(__dirname, "fixtures/mock-cert.pem"),
  "utf8",
);

function loadFixture(name: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(__dirname, "fixtures", name), "utf8"),
  ) as Record<string, unknown>;
}

const pushEvent = loadFixture("push.json");
const pullOpened = loadFixture("pull_request.opened.json");
const pullSynchronize = loadFixture("pull_request.synchronize.json");
const installationCreated = loadFixture("installation.created.json");

const mockRepo = (overrides: Partial<Repository> = {}): Repository =>
  ({
    id: "repo_demo",
    githubInstallationId: 2n,
    owner: "acme",
    name: "demo",
    defaultBranch: "main",
    blockMergeOnBroken: false,
    createdAt: new Date("2026-07-01T00:00:00Z"),
    ...overrides,
  }) as Repository;

function compareReply() {
  return {
    url: "https://api.github.com/repos/acme/demo/compare/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa...bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    status: "ahead",
    ahead_by: 1,
    behind_by: 0,
    total_commits: 1,
    commits: [
      {
        sha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        commit: { message: "clamp payment amounts" },
      },
    ],
    files: [
      {
        filename: "src/payments/capture.ts",
        status: "modified",
        patch:
          "@@ -1,3 +1,4 @@\n-export function capture() {}\n+export function capture(amount: number) {\n+  return Math.max(0, amount);\n+}",
      },
    ],
    merge_base_commit: {
      sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      commit: { message: "base" },
    },
  };
}

describe("resolveCheckConclusion / comment body", () => {
  it("fails the check only when broken claims and blockMergeOnBroken", () => {
    const broken = [
      {
        id: "1",
        statement: "x",
        kind: "invariant",
        status: "broken",
        explanation: "regression",
        lastVerifiedAt: new Date(),
      },
    ];
    expect(resolveCheckConclusion(broken, false)).toBe("neutral");
    expect(resolveCheckConclusion(broken, true)).toBe("failure");
    expect(resolveCheckConclusion([], true)).toBe("success");
  });

  it("includes the find-and-edit marker and explanation for broken claims", () => {
    const body = buildClaimsCommentBody([
      {
        id: "1",
        statement: "Balances stay non-negative",
        kind: "invariant",
        status: "broken",
        explanation: "Floor removed in capture()",
        lastVerifiedAt: new Date("2026-07-20T12:00:00Z"),
      },
    ]);
    expect(body).toContain(COMMENT_MARKER);
    expect(body).toContain("Balances stay non-negative");
    expect(body).toContain("Floor removed in capture()");
    expect(body).toContain("| invariant |");
  });
});

describe("Intentry GitHub App", () => {
  let probot: Probot;

  beforeEach(() => {
    nock.disableNetConnect();
    probot = new Probot({
      appId: 123,
      privateKey,
      Octokit: ProbotOctokit.defaults({
        retry: { enabled: false },
        throttle: { enabled: false },
      }),
    });
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("registers repositories on installation.created", async () => {
    const upserted: Array<{ owner: string; name: string }> = [];
    probot.load(
      createIntentryGitHubApp({
        upsertRepository: async (ref) => {
          upserted.push({ owner: ref.owner, name: ref.name });
          return mockRepo({ owner: ref.owner, name: ref.name });
        },
      }),
    );

    await probot.receive({
      id: "installation-created",
      name: "installation",
      payload: installationCreated,
    } as Parameters<Probot["receive"]>[0]);

    expect(upserted).toEqual([
      { owner: "acme", name: "demo" },
      { owner: "acme", name: "payments" },
    ]);
  });

  it("on push: compares commits and runs claim extraction", async () => {
    const extract = vi.fn().mockResolvedValue([]);
    const upsert = vi.fn().mockResolvedValue(mockRepo());

    const github = nock("https://api.github.com")
      .post("/app/installations/2/access_tokens")
      .reply(200, { token: "test", permissions: { contents: "read" } })
      .get(
        "/repos/acme/demo/compare/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa...bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      )
      .reply(200, compareReply());

    probot.load(
      createIntentryGitHubApp({
        upsertRepository: upsert,
        extractAndFilter: extract,
      }),
    );

    await probot.receive({
      id: "push-1",
      name: "push",
      payload: pushEvent,
    } as Parameters<Probot["receive"]>[0]);

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: "acme",
        name: "demo",
        installationId: 2,
      }),
    );
    expect(extract).toHaveBeenCalledWith(
      expect.objectContaining({
        repositoryId: "repo_demo",
        commitSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        filesChanged: ["src/payments/capture.ts"],
        commitMessage: "clamp payment amounts",
      }),
    );
    expect(extract.mock.calls[0]?.[0].diff).toContain("Math.max(0, amount)");
    expect(github.isDone()).toBe(true);
  });

  it("on pull_request.opened: extracts, enqueues verify, creates comment + check", async () => {
    const extract = vi.fn().mockResolvedValue([]);
    const enqueue = vi.fn().mockResolvedValue("job-1");
    const wait = vi.fn().mockResolvedValue(undefined);
    const upsert = vi
      .fn()
      .mockResolvedValue(mockRepo({ blockMergeOnBroken: true }));
    const loadRows = vi.fn().mockResolvedValue([
      {
        id: "claim_1",
        statement: "Balances stay non-negative",
        kind: "invariant",
        status: "broken",
        explanation: "Floor removed in capture()",
        lastVerifiedAt: new Date("2026-07-20T12:00:00Z"),
      },
    ]);

    let createdComment: { body?: string } | undefined;
    let createdCheck:
      | {
          name?: string;
          head_sha?: string;
          conclusion?: string;
        }
      | undefined;

    const github = nock("https://api.github.com")
      .post("/app/installations/2/access_tokens")
      .reply(200, {
        token: "test",
        permissions: {
          contents: "read",
          pull_requests: "write",
          checks: "write",
        },
      })
      .get(
        "/repos/acme/demo/compare/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa...bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      )
      .reply(200, compareReply())
      .get("/repos/acme/demo/issues/42/comments")
      .query(true)
      .reply(200, [])
      .post("/repos/acme/demo/issues/42/comments", (body: { body: string }) => {
        createdComment = body;
        expect(body.body).toContain(COMMENT_MARKER);
        expect(body.body).toContain("Balances stay non-negative");
        expect(body.body).toContain("Floor removed in capture()");
        return true;
      })
      .reply(200, { id: 9001 })
      .post("/repos/acme/demo/check-runs", (body: Record<string, string>) => {
        createdCheck = body;
        expect(body.name).toBe("Intentry Claims");
        expect(body.head_sha).toBe("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
        expect(body.conclusion).toBe("failure");
        return true;
      })
      .reply(200, { id: 55 });

    probot.load(
      createIntentryGitHubApp({
        upsertRepository: upsert,
        extractAndFilter: extract,
        enqueueVerificationRun: enqueue,
        waitForVerificationJob: wait,
        loadClaimReportRows: loadRows,
      }),
    );

    await probot.receive({
      id: "pr-opened",
      name: "pull_request",
      payload: pullOpened,
    } as Parameters<Probot["receive"]>[0]);

    expect(extract).toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledWith({
      repositoryId: "repo_demo",
      commitSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    });
    expect(wait).toHaveBeenCalledWith("job-1");
    expect(createdComment?.body).toContain("| broken |");
    expect(createdCheck?.conclusion).toBe("failure");
    expect(github.isDone()).toBe(true);
  });

  it("on pull_request.synchronize: updates an existing Intentry comment", async () => {
    const extract = vi.fn().mockResolvedValue([]);
    const enqueue = vi.fn().mockResolvedValue("job-2");
    const wait = vi.fn().mockResolvedValue(undefined);
    const upsert = vi.fn().mockResolvedValue(mockRepo());
    const loadRows = vi.fn().mockResolvedValue([
      {
        id: "claim_1",
        statement: "Balances stay non-negative",
        kind: "invariant",
        status: "active",
        explanation: null,
        lastVerifiedAt: new Date("2026-07-20T13:00:00Z"),
      },
    ]);

    let updatedCommentId: number | undefined;

    const github = nock("https://api.github.com")
      .post("/app/installations/2/access_tokens")
      .reply(200, {
        token: "test",
        permissions: {
          contents: "read",
          pull_requests: "write",
          checks: "write",
        },
      })
      .get(
        "/repos/acme/demo/compare/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa...cccccccccccccccccccccccccccccccccccccccc",
      )
      .reply(200, {
        ...compareReply(),
        commits: [
          {
            sha: "cccccccccccccccccccccccccccccccccccccccc",
            commit: { message: "fix clamp" },
          },
        ],
      })
      .get("/repos/acme/demo/issues/42/comments")
      .query(true)
      .reply(200, [
        {
          id: 777,
          body: `${COMMENT_MARKER}\n\n## Intentry claim status\n\nold`,
          user: { login: "intentry[bot]", type: "Bot" },
        },
      ])
      .patch(
        "/repos/acme/demo/issues/comments/777",
        (body: { body: string }) => {
          updatedCommentId = 777;
          expect(body.body).toContain(COMMENT_MARKER);
          expect(body.body).toContain("| active |");
          expect(body.body).not.toContain("\nold");
          return true;
        },
      )
      .reply(200, { id: 777 })
      .post("/repos/acme/demo/check-runs", (body: { conclusion: string }) => {
        expect(body.conclusion).toBe("success");
        return true;
      })
      .reply(200, { id: 56 });

    probot.load(
      createIntentryGitHubApp({
        upsertRepository: upsert,
        extractAndFilter: extract,
        enqueueVerificationRun: enqueue,
        waitForVerificationJob: wait,
        loadClaimReportRows: loadRows,
      }),
    );

    await probot.receive({
      id: "pr-synchronize",
      name: "pull_request",
      payload: pullSynchronize,
    } as Parameters<Probot["receive"]>[0]);

    expect(updatedCommentId).toBe(777);
    expect(enqueue).toHaveBeenCalledWith({
      repositoryId: "repo_demo",
      commitSha: "cccccccccccccccccccccccccccccccccccccccc",
    });
    expect(github.isDone()).toBe(true);
  });
});
