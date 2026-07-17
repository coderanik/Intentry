import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compileClaim } from "./compile-claim.js";
import {
  CLAIM_KINDS,
  TARGET_LANGUAGES,
  type ClaimKind,
} from "./compiled-test.js";
import { sampleClaims } from "./sample-claims.js";

function readGolden(name: string): string {
  return readFileSync(
    new URL(`./__fixtures__/${name}`, import.meta.url),
    "utf8",
  );
}

const expectedSlugs: Record<ClaimKind, string> = {
  invariant: "a-captured-payment-never-leaves-the-merchant-balance-below-zero",
  boundary:
    "refund-amounts-at-the-configured-limits-are-accepted-without-overflowing-the-ledger",
  ordering:
    "configuration-flags-take-precedence-regardless-of-the-order-sources-are-loaded",
  idempotence: "enqueuing-the-same-delivery-twice-yields-the-same-queue-state",
};

describe("compileClaim golden files", () => {
  for (const language of TARGET_LANGUAGES) {
    for (const kind of CLAIM_KINDS) {
      it(`compiles the sample ${kind} claim to ${language}`, () => {
        const compiled = compileClaim(sampleClaims[kind], language);

        expect(compiled.status).toBe("compiled");
        if (compiled.status !== "compiled") {
          return;
        }

        const expectedFileName =
          language === "typescript"
            ? `intentry-claim-${expectedSlugs[kind]}.test.ts`
            : `test_intentry_claim_${expectedSlugs[kind].replaceAll("-", "_")}.py`;

        expect(compiled.language).toBe(language);
        expect(compiled.fileName).toBe(expectedFileName);
        expect(compiled.code).toBe(readGolden(`${kind}.${language}.golden`));
      });
    }
  }
});

describe("compileClaim untestable claims", () => {
  function compileExpectingUntestable(
    claim: Parameters<typeof compileClaim>[0],
    language: string,
  ): { reason: string; messages: string[] } {
    const messages: string[] = [];
    const result = compileClaim(claim, language, {
      logger: (message) => {
        messages.push(message);
      },
    });
    expect(result.status).toBe("untestable");
    if (result.status !== "untestable") {
      throw new Error("expected an untestable result");
    }
    return { reason: result.reason, messages };
  }

  it("rejects unsupported target languages and logs why", () => {
    const { reason, messages } = compileExpectingUntestable(
      sampleClaims.invariant,
      "rust",
    );
    expect(reason).toContain('unsupported target language "rust"');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Claim marked untestable");
  });

  it("rejects unsupported claim kinds", () => {
    const { reason } = compileExpectingUntestable(
      { ...sampleClaims.invariant, kind: "performance" },
      "typescript",
    );
    expect(reason).toContain('unsupported claim kind "performance"');
  });

  it("rejects claims without relatedFiles", () => {
    const { reason } = compileExpectingUntestable(
      { ...sampleClaims.invariant, relatedFiles: [] },
      "typescript",
    );
    expect(reason).toContain("no relatedFiles");
  });

  it("rejects claims whose inputGeneratorSpec does not match the schema", () => {
    const { reason } = compileExpectingUntestable(
      { ...sampleClaims.invariant, inputGeneratorSpec: { strategy: "vibes" } },
      "typescript",
    );
    expect(reason).toContain("inputGeneratorSpec is not compilable");
  });

  it("rejects idempotence claims without an equalResults assertion", () => {
    const { reason } = compileExpectingUntestable(
      { ...sampleClaims.invariant, kind: "idempotence" },
      "python",
    );
    expect(reason).toContain('"equalResults"');
  });

  it("rejects ordering claims without an array argument to permute", () => {
    const { reason } = compileExpectingUntestable(
      { ...sampleClaims.invariant, kind: "ordering" },
      "typescript",
    );
    expect(reason).toContain("array argument");
  });

  it("rejects boundary claims without bounded numeric arguments", () => {
    const { reason } = compileExpectingUntestable(
      {
        ...sampleClaims.boundary,
        inputGeneratorSpec: {
          function: "applyRefund",
          arguments: [{ name: "note", type: "string" }],
        },
      },
      "python",
    );
    expect(reason).toContain("min and max bounds");
  });
});
