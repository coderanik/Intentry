import { describe, expect, it } from "vitest";
import { checkFalsifiability } from "./check-falsifiability.js";
import type { ClaimDraft } from "./claim-draft.js";
import {
  extractAndFilter,
  type PersistableClaim,
} from "./extract-and-filter.js";
import { extractClaims } from "./extract-claims.js";
import type { LlmClient, LlmCompletionRequest } from "./llm-client.js";

class MockLlmClient implements LlmClient {
  readonly model = "mock-model";
  readonly requests: LlmCompletionRequest[] = [];
  readonly #responses: string[];

  constructor(responses: string[]) {
    this.#responses = [...responses];
  }

  complete(request: LlmCompletionRequest): Promise<string> {
    this.requests.push(request);
    const next = this.#responses.shift();
    if (next === undefined) {
      throw new Error("MockLlmClient ran out of queued responses");
    }
    return Promise.resolve(next);
  }
}

function draft(overrides: Partial<ClaimDraft> = {}): ClaimDraft {
  return {
    statement:
      "Retrying a webhook delivery with the same delivery id never enqueues a second job.",
    kind: "idempotence",
    falsifiabilityScore: 0.9,
    relatedFiles: ["src/webhooks/enqueue.ts"],
    inputGeneratorSpec: { strategy: "repeat-request", attempts: 2 },
    assertionSpec: { type: "row-count", expected: 1 },
    ...overrides,
  };
}

const sampleDiff =
  "diff --git a/src/webhooks/enqueue.ts b/src/webhooks/enqueue.ts";
const sampleCommitMessage = "fix: dedupe webhook deliveries by delivery id";
const sampleFilesChanged = ["src/webhooks/enqueue.ts"];

const extractionArgs = [
  sampleDiff,
  sampleCommitMessage,
  sampleFilesChanged,
] as [string, string, string[]];

describe("extractClaims", () => {
  it("returns validated claim drafts on the first attempt", async () => {
    const client = new MockLlmClient([JSON.stringify({ claims: [draft()] })]);

    const claims = await extractClaims(...extractionArgs, client);

    expect(claims).toEqual([draft()]);
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]?.messages[0]?.content).toContain(
      "fix: dedupe webhook deliveries by delivery id",
    );
  });

  it("retries once with the validation error when the response is malformed", async () => {
    const client = new MockLlmClient([
      "here you go: { claims: oops",
      JSON.stringify({ claims: [draft()] }),
    ]);

    const claims = await extractClaims(...extractionArgs, client);

    expect(claims).toEqual([draft()]);
    expect(client.requests).toHaveLength(2);

    const retryMessages = client.requests[1]?.messages ?? [];
    expect(retryMessages).toHaveLength(3);
    expect(retryMessages[1]?.role).toBe("assistant");
    expect(retryMessages[1]?.content).toBe("here you go: { claims: oops");
    expect(retryMessages[2]?.content).toContain(
      "Your previous response was invalid",
    );
  });

  it("retries once when the JSON parses but fails schema validation", async () => {
    const client = new MockLlmClient([
      JSON.stringify({ claims: [{ statement: "missing every other field" }] }),
      JSON.stringify({ claims: [draft()] }),
    ]);

    const claims = await extractClaims(...extractionArgs, client);

    expect(claims).toEqual([draft()]);
    expect(client.requests).toHaveLength(2);
  });

  it("throws after the retry also fails", async () => {
    const client = new MockLlmClient(["not json", "still not json"]);

    await expect(extractClaims(...extractionArgs, client)).rejects.toThrow(
      /invalid JSON after one retry/,
    );
    expect(client.requests).toHaveLength(2);
  });
});

describe("checkFalsifiability", () => {
  it("passes with a counterexample sketch", async () => {
    const client = new MockLlmClient([
      JSON.stringify({
        passes: true,
        counterexampleSketch:
          "Deliver id 'evt_1' twice concurrently; a buggy implementation enqueues two jobs.",
      }),
    ]);

    const result = await checkFalsifiability(draft(), client);

    expect(result.passes).toBe(true);
    expect(result.counterexampleSketch).toContain("evt_1");
  });

  it("fails when the model cannot construct a counterexample", async () => {
    const client = new MockLlmClient([JSON.stringify({ passes: false })]);

    const result = await checkFalsifiability(draft(), client);

    expect(result).toEqual({ passes: false });
  });
});

describe("extractAndFilter", () => {
  it("keeps falsifiable claims above the threshold and persists them", async () => {
    const lowScore = draft({
      statement: "The code is generally cleaner after this change.",
      falsifiabilityScore: 0.2,
    });
    const good = draft();
    const unfalsifiable = draft({
      statement: "The queue behaves reasonably under load.",
      falsifiabilityScore: 0.8,
    });

    const client = new MockLlmClient([
      JSON.stringify({ claims: [lowScore, good, unfalsifiable] }),
      JSON.stringify({
        passes: true,
        counterexampleSketch: "Duplicate delivery id creates a second job.",
      }),
      JSON.stringify({ passes: false }),
    ]);

    const persisted: PersistableClaim[][] = [];
    const accepted = await extractAndFilter(
      {
        repositoryId: "repo_1",
        commitSha: "a".repeat(40),
        diff: sampleDiff,
        commitMessage: sampleCommitMessage,
        filesChanged: sampleFilesChanged,
      },
      {
        client,
        persistClaims: (claims) => {
          persisted.push(claims);
          return Promise.resolve();
        },
      },
    );

    expect(accepted).toHaveLength(1);
    expect(accepted[0]?.draft).toEqual(good);
    expect(accepted[0]?.counterexampleSketch).toContain("second job");

    // 1 extraction call + 2 falsifiability calls; the low-score claim is
    // discarded before ever reaching the verifier.
    expect(client.requests).toHaveLength(3);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toEqual([
      {
        repositoryId: "repo_1",
        commitSha: "a".repeat(40),
        statement: good.statement,
        kind: good.kind,
        falsifiabilityScore: good.falsifiabilityScore,
        relatedFiles: good.relatedFiles,
        inputGeneratorSpec: good.inputGeneratorSpec,
        assertionSpec: good.assertionSpec,
        authoringModel: "mock-model",
        verifierModel: "mock-model",
      },
    ]);
  });

  it("does not persist anything when every claim is rejected", async () => {
    const client = new MockLlmClient([
      JSON.stringify({ claims: [draft({ falsifiabilityScore: 0.8 })] }),
      JSON.stringify({ passes: false }),
    ]);

    let persistCalls = 0;
    const accepted = await extractAndFilter(
      {
        repositoryId: "repo_1",
        commitSha: "b".repeat(40),
        diff: sampleDiff,
        commitMessage: sampleCommitMessage,
        filesChanged: sampleFilesChanged,
      },
      {
        client,
        persistClaims: () => {
          persistCalls += 1;
          return Promise.resolve();
        },
      },
    );

    expect(accepted).toEqual([]);
    expect(persistCalls).toBe(0);
  });

  it("respects a custom falsifiability threshold", async () => {
    const borderline = draft({ falsifiabilityScore: 0.6 });
    const client = new MockLlmClient([
      JSON.stringify({ claims: [borderline] }),
    ]);

    const accepted = await extractAndFilter(
      {
        repositoryId: "repo_1",
        commitSha: "c".repeat(40),
        diff: sampleDiff,
        commitMessage: sampleCommitMessage,
        filesChanged: sampleFilesChanged,
      },
      {
        client,
        falsifiabilityThreshold: 0.7,
        persistClaims: () => Promise.resolve(),
      },
    );

    expect(accepted).toEqual([]);
    // Only the extraction call: the claim never reaches the verifier.
    expect(client.requests).toHaveLength(1);
  });
});
