import type { Prisma } from "@intentry/db";
import {
  createExtractionClient,
  createFalsifiabilityClient,
  inferProviderFromModel,
  loadModelConfig,
} from "../config/index.js";
import { checkFalsifiability } from "./check-falsifiability.js";
import type { ClaimDraft } from "./claim-draft.js";
import { extractClaims } from "./extract-claims.js";
import type { LlmClient } from "./llm-client.js";
import {
  persistClaimsWithDedup,
  type PersistLifecycleResult,
} from "../lifecycle/persist-with-dedup.js";
import type { EmbeddingClient } from "../lifecycle/embedding-client.js";

export interface ExtractAndFilterInput {
  repositoryId: string;
  commitSha: string;
  diff: string;
  commitMessage: string;
  filesChanged: string[];
}

export interface PersistableClaim {
  repositoryId: string;
  commitSha: string;
  statement: string;
  kind: ClaimDraft["kind"];
  falsifiabilityScore: number;
  relatedFiles: string[];
  inputGeneratorSpec: Record<string, unknown>;
  assertionSpec: Record<string, unknown>;
  authoringModel: string;
  verifierModel: string;
}

export interface AcceptedClaim {
  draft: ClaimDraft;
  counterexampleSketch: string;
}

export interface ExtractAndFilterOptions {
  /** Claims scoring below this are discarded. Defaults to 0.5. */
  falsifiabilityThreshold?: number;
  /** Overrides both extraction and falsifiability clients when set. */
  client?: LlmClient;
  extractionClient?: LlmClient;
  falsifiabilityClient?: LlmClient;
  embeddings?: EmbeddingClient;
  similarityThreshold?: number;
  /** Override persistence. Defaults to deduping persist against active claims. */
  persistClaims?: (claims: PersistableClaim[]) => Promise<void>;
  onLifecycle?: (result: PersistLifecycleResult) => void;
}

const DEFAULT_FALSIFIABILITY_THRESHOLD = 0.5;

function resolveThreshold(override: number | undefined): number {
  if (override !== undefined) {
    return override;
  }
  const fromEnv = Number.parseFloat(
    process.env.CLAIM_FALSIFIABILITY_THRESHOLD ?? "",
  );
  return Number.isFinite(fromEnv) ? fromEnv : DEFAULT_FALSIFIABILITY_THRESHOLD;
}

async function persistWithDatabase(claims: PersistableClaim[]): Promise<void> {
  const { getPrismaClient } = await import("@intentry/db");
  await getPrismaClient().claim.createMany({
    data: claims.map((claim) => ({
      ...claim,
      inputGeneratorSpec: claim.inputGeneratorSpec as Prisma.InputJsonObject,
      assertionSpec: claim.assertionSpec as Prisma.InputJsonObject,
    })),
  });
}

/**
 * Extracts claim drafts from a change, discards drafts that score below the
 * falsifiability threshold or that the adversarial check cannot falsify, and
 * persists the survivors with embedding-based deduplication (superseding
 * near-duplicates that share relatedFiles).
 */
export async function extractAndFilter(
  input: ExtractAndFilterInput,
  options: ExtractAndFilterOptions = {},
): Promise<AcceptedClaim[]> {
  const config = loadModelConfig();
  const extractionClient =
    options.extractionClient ?? options.client ?? createExtractionClient(config);
  const falsifiabilityClient =
    options.falsifiabilityClient ??
    options.client ??
    createFalsifiabilityClient(config);
  const threshold = resolveThreshold(options.falsifiabilityThreshold);

  const drafts = await extractClaims(
    input.diff,
    input.commitMessage,
    input.filesChanged,
    extractionClient,
  );

  const accepted: AcceptedClaim[] = [];
  for (const draft of drafts) {
    if (draft.falsifiabilityScore < threshold) {
      continue;
    }
    const check = await checkFalsifiability(draft, falsifiabilityClient);
    if (!check.passes || check.counterexampleSketch === undefined) {
      continue;
    }
    accepted.push({ draft, counterexampleSketch: check.counterexampleSketch });
  }

  if (accepted.length > 0) {
    const authoringProvider =
      inferProviderFromModel(extractionClient.model) ??
      config.verifierFallbackProvider;
    const verifierRef = config.verifierModelMap[authoringProvider];
    // When a single mock/client override is injected, keep authoring and
    // verifier model ids aligned for tests and local stubs.
    const verifierModel = options.client
      ? extractionClient.model
      : verifierRef.model;

    const persistable = accepted.map(({ draft }) => ({
      repositoryId: input.repositoryId,
      commitSha: input.commitSha,
      statement: draft.statement,
      kind: draft.kind,
      falsifiabilityScore: draft.falsifiabilityScore,
      relatedFiles: draft.relatedFiles,
      inputGeneratorSpec: draft.inputGeneratorSpec,
      assertionSpec: draft.assertionSpec,
      authoringModel: extractionClient.model,
      verifierModel,
    }));

    if (options.persistClaims) {
      await options.persistClaims(persistable);
    } else {
      const lifecycle = await persistClaimsWithDedup(persistable, {
        embeddings: options.embeddings,
        similarityThreshold: options.similarityThreshold,
      });
      options.onLifecycle?.(lifecycle);
    }
  }

  return accepted;
}

/** @deprecated Prefer default deduping persist; kept for tests that inject createMany. */
export { persistWithDatabase };
