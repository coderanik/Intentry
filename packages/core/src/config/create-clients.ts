import {
  AnthropicLlmClient,
  OpenAiLlmClient,
  type LlmClient,
} from "../extraction/llm-client.js";
import { getModelConfig, loadModelConfig } from "./load-model-config.js";
import type { ModelConfig, ModelRef, ProviderId } from "./types.js";

/**
 * Infers the authoring provider from a stored model id string (claim.authoringModel).
 */
export function inferProviderFromModel(model: string): ProviderId | undefined {
  const normalized = model.trim().toLowerCase();
  if (normalized.startsWith("claude") || normalized.includes("anthropic")) {
    return "anthropic";
  }
  if (
    normalized.startsWith("gpt") ||
    normalized.includes("openai") ||
    /^o\d/.test(normalized)
  ) {
    return "openai";
  }
  if (
    normalized.includes("local") ||
    normalized.includes("ollama") ||
    normalized.includes("compatible")
  ) {
    return "openai-compatible";
  }
  return undefined;
}

export function createLlmClient(ref: ModelRef): LlmClient {
  if (ref.provider === "anthropic") {
    return new AnthropicLlmClient({
      model: ref.model,
      apiKey: ref.apiKey,
    });
  }

  return new OpenAiLlmClient({
    model: ref.model,
    apiKey: ref.apiKey,
    baseURL: ref.baseUrl,
  });
}

export function createExtractionClient(
  config: ModelConfig = getModelConfig(),
): LlmClient {
  return createLlmClient(config.extractionModel);
}

export function createFalsifiabilityClient(
  config: ModelConfig = getModelConfig(),
): LlmClient {
  return createLlmClient(config.falsifiabilityCheckModel);
}

/**
 * Builds the adversarial verifier client for a claim authored by `authoringModel`.
 * Routing comes from config.verifierModelMap (never same-provider as authoring).
 * Unknown authoring models use verifierFallbackProvider as the verifier itself.
 */
export function createVerifierClientFromConfig(
  authoringModel: string,
  config: ModelConfig = getModelConfig(),
): LlmClient {
  const authoringProvider = inferProviderFromModel(authoringModel);
  if (authoringProvider === undefined) {
    return createLlmClient(
      config.verifierEndpoints[config.verifierFallbackProvider],
    );
  }
  return createLlmClient(config.verifierModelMap[authoringProvider]);
}

/** Prefer createExtractionClient(loadModelConfig(env)). */
export function createLlmClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): LlmClient {
  return createExtractionClient(loadModelConfig(env));
}
