import { describe, expect, it } from "vitest";
import {
  AnthropicLlmClient,
  OpenAiLlmClient,
  type LlmClient,
  type LlmCompletionRequest,
} from "../extraction/llm-client.js";
import { explainFailure } from "./explain-failure.js";
import {
  createVerifierClient,
  inferProviderFromModel,
  parseProviderMap,
  resolveVerifierProvider,
} from "./model-routing.js";
import { ModelConfigError } from "../config/types.js";

class MockLlmClient implements LlmClient {
  readonly model = "mock-verifier";
  readonly requests: LlmCompletionRequest[] = [];
  readonly #response: string;

  constructor(response: string) {
    this.#response = response;
  }

  complete(request: LlmCompletionRequest): Promise<string> {
    this.requests.push(request);
    return Promise.resolve(this.#response);
  }
}

describe("inferProviderFromModel", () => {
  it("maps model names to providers", () => {
    expect(inferProviderFromModel("claude-sonnet-4-5")).toBe("anthropic");
    expect(inferProviderFromModel("gpt-4o")).toBe("openai");
    expect(inferProviderFromModel("o3-mini")).toBe("openai");
    expect(inferProviderFromModel("llama-local")).toBe("openai-compatible");
    expect(inferProviderFromModel("mystery-model")).toBeUndefined();
  });
});

describe("resolveVerifierProvider", () => {
  it("flips providers by default so the author never verifies itself", () => {
    expect(resolveVerifierProvider("gpt-4o", {})).toBe("anthropic");
    expect(resolveVerifierProvider("claude-sonnet-4-5", {})).toBe("openai");
  });

  it("rejects a map that routes a provider to itself", () => {
    expect(() =>
      resolveVerifierProvider("gpt-4o", {
        VERIFIER_PROVIDER_MAP: "openai=openai",
      }),
    ).toThrow(ModelConfigError);
  });

  it("honors a valid cross-provider map override", () => {
    const env = {
      VERIFIER_MODEL_MAP: "openai=anthropic,anthropic=openai",
      ANTHROPIC_API_KEY: "k",
      OPENAI_API_KEY: "k",
    };
    expect(resolveVerifierProvider("gpt-4o", env)).toBe("anthropic");
    expect(resolveVerifierProvider("claude-sonnet-4-5", env)).toBe("openai");
  });

  it("rejects malformed map entries", () => {
    expect(() => parseProviderMap("nonsense,anthropic=grok")).toThrow(
      ModelConfigError,
    );
  });

  it("uses the configured fallback when the authoring provider is unknown", () => {
    expect(resolveVerifierProvider("mystery-model", {})).toBe("anthropic");
    expect(
      resolveVerifierProvider("mystery-model", {
        VERIFIER_FALLBACK_PROVIDER: "openai",
        OPENAI_API_KEY: "k",
        ANTHROPIC_API_KEY: "k",
      }),
    ).toBe("openai");
  });
});

describe("createVerifierClient", () => {
  it("builds an Anthropic client for OpenAI-authored claims", () => {
    const client = createVerifierClient("gpt-4o", {
      ANTHROPIC_API_KEY: "test-key",
      VERIFIER_MODEL_ANTHROPIC: "claude-verifier-model",
    });
    expect(client).toBeInstanceOf(AnthropicLlmClient);
    expect(client.model).toBe("claude-verifier-model");
  });

  it("builds an OpenAI client for Anthropic-authored claims", () => {
    const client = createVerifierClient("claude-sonnet-4-5", {
      OPENAI_API_KEY: "test-key",
      VERIFIER_MODEL_OPENAI: "gpt-verifier-model",
    });
    expect(client).toBeInstanceOf(OpenAiLlmClient);
    expect(client.model).toBe("gpt-verifier-model");
  });
});

describe("explainFailure", () => {
  it("sends the statement, failing output, and diff, returning trimmed text", async () => {
    const client = new MockLlmClient(
      "  The refactor dropped the floor at zero, so negative amounts pass through. \n",
    );

    const explanation = await explainFailure(
      {
        statement: "Balances never go below zero.",
        failingOutput: "Counterexample: [-5]",
        diff: "- return Math.max(0, balance);\n+ return balance;",
      },
      client,
    );

    expect(explanation).toBe(
      "The refactor dropped the floor at zero, so negative amounts pass through.",
    );
    const request = client.requests[0];
    expect(request?.messages[0]?.content).toContain(
      "Balances never go below zero.",
    );
    expect(request?.messages[0]?.content).toContain("Counterexample: [-5]");
    expect(request?.messages[0]?.content).toContain("Math.max(0, balance)");
  });
});
