import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LlmCompletionRequest {
  system: string;
  messages: LlmMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface LlmClient {
  readonly model: string;
  complete(request: LlmCompletionRequest): Promise<string>;
}

const DEFAULT_MAX_TOKENS = 4096;

export class AnthropicLlmClient implements LlmClient {
  readonly model: string;
  readonly #sdk: Anthropic;

  constructor(options: { model: string; apiKey?: string | undefined }) {
    this.model = options.model;
    this.#sdk = new Anthropic({ apiKey: options.apiKey });
  }

  async complete(request: LlmCompletionRequest): Promise<string> {
    const response = await this.#sdk.messages.create({
      model: this.model,
      system: request.system,
      messages: request.messages,
      max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
      temperature: request.temperature ?? 0,
    });
    return response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("");
  }
}

export class OpenAiLlmClient implements LlmClient {
  readonly model: string;
  readonly #sdk: OpenAI;

  constructor(options: {
    model: string;
    apiKey?: string | undefined;
    /** OpenAI-compatible base URL (Ollama, vLLM, LiteLLM, etc.). */
    baseURL?: string | undefined;
  }) {
    this.model = options.model;
    this.#sdk = new OpenAI({
      apiKey: options.apiKey ?? "not-needed",
      baseURL: options.baseURL,
    });
  }

  async complete(request: LlmCompletionRequest): Promise<string> {
    const response = await this.#sdk.chat.completions.create({
      model: this.model,
      messages: [
        { role: "system", content: request.system },
        ...request.messages,
      ],
      max_completion_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
      temperature: request.temperature ?? 0,
    });
    return response.choices[0]?.message.content ?? "";
  }
}
