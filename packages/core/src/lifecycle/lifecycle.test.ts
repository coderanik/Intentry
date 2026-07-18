import { describe, expect, it } from "vitest";
import { findDuplicateClaim, relatedFilesOverlap } from "./dedup.js";
import { LocalTokenEmbeddingClient } from "./embedding-client.js";
import {
  DEFAULT_DEDUP_SIMILARITY_THRESHOLD,
  cosineSimilarity,
} from "./similarity.js";
import { evaluateStaleness } from "./staleness.js";

/**
 * Fixed statement pairs used to tune DEFAULT_DEDUP_SIMILARITY_THRESHOLD.
 * Near-duplicates should land above the threshold; different claims below.
 */
export const NEAR_DUPLICATE_PAIRS: Array<[string, string]> = [
  [
    "A captured payment never leaves the merchant balance below zero.",
    "Capturing a payment never drops the merchant balance under zero.",
  ],
  [
    "Retrying a webhook delivery with the same delivery id never enqueues a second job.",
    "Enqueueing the same webhook delivery id twice never creates a second job.",
  ],
  [
    "Refund amounts at the configured limits are accepted without overflowing the ledger.",
    "Refunds at configured limit amounts are accepted and do not overflow the ledger.",
  ],
];

export const DIFFERENT_PAIRS: Array<[string, string]> = [
  [
    "A captured payment never leaves the merchant balance below zero.",
    "Refund amounts at the configured limits are accepted without overflowing the ledger.",
  ],
  [
    "Retrying a webhook delivery with the same delivery id never enqueues a second job.",
    "Configuration flags take precedence regardless of the order sources are loaded.",
  ],
  [
    "Balances stay non-negative after every capture.",
    "Sort keys are stable across equivalent input permutations.",
  ],
];

describe("cosineSimilarity", () => {
  it("returns 1 for identical vectors", () => {
    expect(cosineSimilarity([1, 0, 1], [1, 0, 1])).toBeCloseTo(1, 5);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
  });
});

describe("relatedFilesOverlap", () => {
  it("detects shared paths", () => {
    expect(relatedFilesOverlap(["a.ts", "b.ts"], ["b.ts", "c.ts"])).toBe(true);
    expect(relatedFilesOverlap(["a.ts"], ["b.ts"])).toBe(false);
  });
});

describe("dedup similarity threshold", () => {
  const embeddings = new LocalTokenEmbeddingClient();

  it("places every near-duplicate pair above the tuned threshold", async () => {
    for (const [a, b] of NEAR_DUPLICATE_PAIRS) {
      const [va, vb] = await embeddings.embed([a, b]);
      const score = cosineSimilarity(va!, vb!);
      expect(
        score,
        `near-duplicate score ${score.toFixed(3)} for:\n  A: ${a}\n  B: ${b}`,
      ).toBeGreaterThanOrEqual(DEFAULT_DEDUP_SIMILARITY_THRESHOLD);
    }
  });

  it("places every genuinely-different pair below the tuned threshold", async () => {
    for (const [a, b] of DIFFERENT_PAIRS) {
      const [va, vb] = await embeddings.embed([a, b]);
      const score = cosineSimilarity(va!, vb!);
      expect(
        score,
        `different score ${score.toFixed(3)} for:\n  A: ${a}\n  B: ${b}`,
      ).toBeLessThan(DEFAULT_DEDUP_SIMILARITY_THRESHOLD);
    }
  });

  it("findDuplicateClaim matches near-duplicates with overlapping files", async () => {
    const pair = NEAR_DUPLICATE_PAIRS[0]!;
    const match = await findDuplicateClaim(
      pair[1],
      ["src/payments/capture.ts"],
      [
        {
          id: "old",
          statement: pair[0],
          relatedFiles: ["src/payments/capture.ts", "src/ledger.ts"],
          status: "active",
        },
      ],
      embeddings,
    );
    expect(match).not.toBeNull();
    expect(match?.existing.id).toBe("old");
    expect(match?.similarity).toBeGreaterThanOrEqual(
      DEFAULT_DEDUP_SIMILARITY_THRESHOLD,
    );
  });

  it("findDuplicateClaim ignores high similarity without file overlap", async () => {
    const pair = NEAR_DUPLICATE_PAIRS[0]!;
    const match = await findDuplicateClaim(
      pair[1],
      ["src/other.ts"],
      [
        {
          id: "old",
          statement: pair[0],
          relatedFiles: ["src/payments/capture.ts"],
          status: "active",
        },
      ],
      embeddings,
    );
    expect(match).toBeNull();
  });

  it("findDuplicateClaim ignores genuinely different statements", async () => {
    const pair = DIFFERENT_PAIRS[0]!;
    const match = await findDuplicateClaim(
      pair[1],
      ["src/payments/capture.ts"],
      [
        {
          id: "old",
          statement: pair[0],
          relatedFiles: ["src/payments/capture.ts"],
          status: "active",
        },
      ],
      embeddings,
    );
    expect(match).toBeNull();
  });
});

describe("evaluateStaleness", () => {
  it("flags claims whose related files are untouched for N commits", async () => {
    const decisions = await evaluateStaleness(
      [
        {
          id: "c1",
          status: "active",
          relatedFiles: ["a.ts"],
          commitSha: "aaa",
          lastVerifiedAt: null,
        },
        {
          id: "c2",
          status: "active",
          relatedFiles: ["b.ts"],
          commitSha: "bbb",
          lastVerifiedAt: null,
        },
        {
          id: "dismissed",
          status: "dismissed",
          relatedFiles: ["a.ts"],
          commitSha: "aaa",
          lastVerifiedAt: null,
        },
      ],
      "head",
      async (files) => (files.includes("a.ts") ? 50 : 10),
      50,
    );

    expect(decisions.find((d) => d.claimId === "c1")?.shouldFlag).toBe(true);
    expect(decisions.find((d) => d.claimId === "c2")?.shouldFlag).toBe(false);
    expect(decisions.find((d) => d.claimId === "dismissed")?.shouldFlag).toBe(
      false,
    );
  });
});
