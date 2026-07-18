import { afterEach, describe, expect, it } from "vitest";
import {
  AnthropicLlmClient,
  OpenAiLlmClient,
} from "../extraction/llm-client.js";
import {
  assertVerifierMapHasNoSelfMaps,
  createExtractionClient,
  createFalsifiabilityClient,
  createVerifierClientFromConfig,
  loadModelConfig,
  ModelConfigError,
  parseVerifierModelMap,
  resetModelConfigCache,
  type ModelRef,
  type ProviderId,
} from "./index.js";

afterEach(() => {
  resetModelConfigCache();
});

describe("loadModelConfig", () => {
  it("loads defaults with cross-provider verifier map", () => {
    const config = loadModelConfig({});
    expect(config.extractionModel.provider).toBe("anthropic");
    expect(config.falsifiabilityCheckModel.provider).toBe("anthropic");
    expect(config.verifierModelMap.anthropic.provider).toBe("openai");
    expect(config.verifierModelMap.openai.provider).toBe("anthropic");
    expect(config.verifierModelMap["openai-compatible"].provider).toBe(
      "anthropic",
    );
  });

  it("supports separate extraction and falsifiability models", () => {
    const config = loadModelConfig({
      EXTRACTION_PROVIDER: "anthropic",
      EXTRACTION_MODEL: "claude-extract",
      FALSIFIABILITY_PROVIDER: "openai",
      FALSIFIABILITY_MODEL: "gpt-falsify",
      OPENAI_API_KEY: "k",
      ANTHROPIC_API_KEY: "k",
    });
    expect(config.extractionModel).toMatchObject({
      provider: "anthropic",
      model: "claude-extract",
    });
    expect(config.falsifiabilityCheckModel).toMatchObject({
      provider: "openai",
      model: "gpt-falsify",
    });
  });

  it("supports openai-compatible endpoints with base URL", () => {
    const config = loadModelConfig({
      EXTRACTION_PROVIDER: "openai-compatible",
      EXTRACTION_MODEL: "llama3.2",
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:11434/v1/",
      ANTHROPIC_API_KEY: "k",
    });
    expect(config.extractionModel).toMatchObject({
      provider: "openai-compatible",
      model: "llama3.2",
      baseUrl: "http://127.0.0.1:11434/v1",
    });
  });

  it("rejects openai-compatible without base URL", () => {
    expect(() =>
      loadModelConfig({
        EXTRACTION_PROVIDER: "openai-compatible",
        EXTRACTION_MODEL: "llama3.2",
      }),
    ).toThrow(ModelConfigError);
  });

  it("rejects verifier maps that send a provider to itself", () => {
    expect(() =>
      loadModelConfig({
        VERIFIER_MODEL_MAP: "openai=openai,anthropic=openai",
      }),
    ).toThrow(/must not map a provider to itself/);
  });

  it("rejects legacy VERIFIER_PROVIDER_MAP self-maps", () => {
    expect(() =>
      loadModelConfig({
        VERIFIER_PROVIDER_MAP: "anthropic=anthropic",
      }),
    ).toThrow(ModelConfigError);
  });

  it("parses explicit verifier model overrides in the map", () => {
    const config = loadModelConfig({
      VERIFIER_MODEL_MAP:
        "anthropic=openai:gpt-verifier,openai=anthropic:claude-verifier",
      OPENAI_API_KEY: "k",
      ANTHROPIC_API_KEY: "k",
    });
    expect(config.verifierModelMap.anthropic.model).toBe("gpt-verifier");
    expect(config.verifierModelMap.openai.model).toBe("claude-verifier");
  });

  it("honors legacy LLM_* aliases for extraction", () => {
    const config = loadModelConfig({
      LLM_PROVIDER: "openai",
      LLM_MODEL: "gpt-legacy",
      OPENAI_API_KEY: "k",
      ANTHROPIC_API_KEY: "k",
    });
    expect(config.extractionModel.model).toBe("gpt-legacy");
    expect(config.extractionModel.provider).toBe("openai");
  });
});

describe("assertVerifierMapHasNoSelfMaps", () => {
  it("lists every identity mapping", () => {
    const map = {
      anthropic: { provider: "anthropic", model: "x" },
      openai: { provider: "openai", model: "y" },
      "openai-compatible": { provider: "anthropic", model: "z" },
    } as Record<ProviderId, ModelRef>;
    expect(() => assertVerifierMapHasNoSelfMaps(map)).toThrow(
      /anthropic→anthropic.*openai→openai/,
    );
  });
});

describe("parseVerifierModelMap", () => {
  it("rejects unknown providers", () => {
    expect(() => parseVerifierModelMap("anthropic=grok")).toThrow(
      ModelConfigError,
    );
  });
});

describe("create clients from config", () => {
  it("builds extraction / falsifiability / verifier clients", () => {
    const config = loadModelConfig({
      EXTRACTION_PROVIDER: "anthropic",
      FALSIFIABILITY_PROVIDER: "openai",
      ANTHROPIC_API_KEY: "a",
      OPENAI_API_KEY: "o",
      VERIFIER_MODEL_ANTHROPIC: "claude-v",
      VERIFIER_MODEL_OPENAI: "gpt-v",
    });
    expect(createExtractionClient(config)).toBeInstanceOf(AnthropicLlmClient);
    expect(createFalsifiabilityClient(config)).toBeInstanceOf(OpenAiLlmClient);
    expect(createVerifierClientFromConfig("gpt-4o", config)).toBeInstanceOf(
      AnthropicLlmClient,
    );
    expect(
      createVerifierClientFromConfig("claude-sonnet-4-5", config).model,
    ).toBe("gpt-v");
  });
});
