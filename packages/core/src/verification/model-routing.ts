/**
 * Compatibility shims over `@intentry/core` model config.
 * Prefer `loadModelConfig` / `createVerifierClientFromConfig` from `../config`.
 */
import type { LlmClient } from "../extraction/llm-client.js";
import {
  createVerifierClientFromConfig,
  inferProviderFromModel,
} from "../config/create-clients.js";
import {
  loadModelConfig,
  parseVerifierModelMap,
  resetModelConfigCache,
} from "../config/load-model-config.js";
import {
  DEFAULT_VERIFIER_MODEL_MAP,
  type ProviderId,
} from "../config/types.js";

export type LlmProvider = ProviderId;

export { inferProviderFromModel };

/** @deprecated Prefer parseVerifierModelMap + loadModelConfig. */
export function parseProviderMap(
  raw: string | undefined,
): Record<ProviderId, ProviderId> {
  const map = { ...DEFAULT_VERIFIER_MODEL_MAP };
  if (!raw?.trim()) {
    return map;
  }
  const parsed = parseVerifierModelMap(raw);
  for (const [from, to] of Object.entries(parsed) as Array<
    [ProviderId, { provider: ProviderId }]
  >) {
    map[from] = to.provider;
  }
  return map;
}

export function resolveVerifierProvider(
  authoringModel: string,
  env: NodeJS.ProcessEnv = process.env,
): ProviderId {
  resetModelConfigCache();
  const config = loadModelConfig(env);
  const authoring = inferProviderFromModel(authoringModel);
  if (authoring === undefined) {
    return config.verifierFallbackProvider;
  }
  return config.verifierModelMap[authoring].provider;
}

/**
 * Builds the LLM client used for adversarial verification of a claim.
 * Validates verifierModelMap (no self-maps) via loadModelConfig.
 */
export function createVerifierClient(
  authoringModel: string,
  env: NodeJS.ProcessEnv = process.env,
): LlmClient {
  resetModelConfigCache();
  return createVerifierClientFromConfig(
    authoringModel,
    loadModelConfig(env),
  );
}
