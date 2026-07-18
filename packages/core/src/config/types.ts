export const PROVIDER_IDS = [
  "anthropic",
  "openai",
  "openai-compatible",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

/** A concrete model endpoint: provider + model id + credentials. */
export interface ModelRef {
  provider: ProviderId;
  model: string;
  apiKey?: string;
  /** Required for openai-compatible (e.g. http://localhost:11434/v1). */
  baseUrl?: string;
}

/**
 * Provider-agnostic model routing for Intentry's LLM call sites.
 *
 * - extractionModel: claim extraction from diffs
 * - falsifiabilityCheckModel: adversarial falsifiability probe (may differ)
 * - verifierModelMap: per authoring provider, which endpoint explains failures
 *   (must never map a provider to itself)
 */
export interface ModelConfig {
  extractionModel: ModelRef;
  falsifiabilityCheckModel: ModelRef;
  verifierModelMap: Record<ProviderId, ModelRef>;
  /**
   * When authoringModel cannot be classified, use this provider as the
   * verifier (not as a map key).
   */
  verifierFallbackProvider: ProviderId;
  /** Concrete verifier endpoints keyed by provider id (for fallback lookup). */
  verifierEndpoints: Record<ProviderId, ModelRef>;
}

export class ModelConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelConfigError";
  }
}

export const DEFAULT_MODELS: Record<ProviderId, string> = {
  anthropic: "claude-sonnet-4-5",
  openai: "gpt-4o",
  "openai-compatible": "local-model",
};

/**
 * Default cross-provider verifier routing. Extraction/verification stay on
 * different providers so a single model's blind spots don't rubber-stamp its
 * own claims.
 */
export const DEFAULT_VERIFIER_MODEL_MAP: Record<ProviderId, ProviderId> = {
  anthropic: "openai",
  openai: "anthropic",
  "openai-compatible": "anthropic",
};
