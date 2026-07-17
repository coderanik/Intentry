import type { ClaimKind, CompilableClaim } from "./compiled-test.js";

/**
 * Fixed sample claims used to generate and verify the golden fixtures in
 * __fixtures__/. Regenerate goldens with `pnpm --filter @intentry/core
 * generate:goldens` after changing templates.
 */
export const sampleClaims: Record<ClaimKind, CompilableClaim> = {
  invariant: {
    statement:
      "A captured payment never leaves the merchant balance below zero.",
    kind: "invariant",
    relatedFiles: ["src/payments/capture.ts", "src/ledger/balance.ts"],
    inputGeneratorSpec: {
      function: "capturePayment",
      arguments: [
        { name: "amountCents", type: "integer", min: 0, max: 100000 },
        { name: "currency", type: "string", minLength: 3, maxLength: 3 },
      ],
    },
    assertionSpec: {
      type: "comparison",
      left: "result.balance",
      op: "gte",
      right: 0,
    },
  },
  boundary: {
    statement:
      "Refund amounts at the configured limits are accepted without overflowing the ledger.",
    kind: "boundary",
    relatedFiles: ["src/refunds/limits.ts"],
    inputGeneratorSpec: {
      function: "applyRefund",
      arguments: [
        { name: "amountCents", type: "integer", min: 1, max: 500000 },
        { name: "dryRun", type: "boolean" },
      ],
    },
    assertionSpec: {
      type: "comparison",
      left: "result.ledgerDelta",
      op: "lte",
      right: 500000,
    },
  },
  ordering: {
    statement:
      "Configuration flags take precedence regardless of the order sources are loaded.",
    kind: "ordering",
    relatedFiles: ["src/config/resolve.ts"],
    inputGeneratorSpec: {
      function: "resolveConfig",
      arguments: [
        {
          name: "sources",
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 12 },
          minLength: 1,
          maxLength: 6,
        },
      ],
    },
    assertionSpec: {
      type: "comparison",
      left: "result.winningSource",
      op: "eq",
      right: "flag",
    },
  },
  idempotence: {
    statement: "Enqueuing the same delivery twice yields the same queue state.",
    kind: "idempotence",
    relatedFiles: ["src/webhooks/enqueue.ts"],
    inputGeneratorSpec: {
      function: "enqueueDelivery",
      arguments: [
        { name: "deliveryId", type: "string", minLength: 1, maxLength: 32 },
        { name: "attempt", type: "integer", min: 0, max: 5 },
      ],
    },
    assertionSpec: { type: "equalResults" },
  },
};
