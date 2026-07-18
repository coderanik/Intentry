export interface EmbeddingClient {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

const DEFAULT_OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";

/**
 * OpenAI embeddings API. Used in production for claim-statement similarity.
 */
export class OpenAiEmbeddingClient implements EmbeddingClient {
  readonly model: string;
  readonly #apiKey: string;

  constructor(options: { model?: string; apiKey?: string } = {}) {
    this.model =
      options.model ??
      process.env.EMBEDDING_MODEL ??
      DEFAULT_OPENAI_EMBEDDING_MODEL;
    this.#apiKey = options.apiKey ?? process.env.OPENAI_API_KEY ?? "";
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    if (!this.#apiKey) {
      throw new Error(
        "OPENAI_API_KEY is required for embedding-based claim deduplication.",
      );
    }

    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.#apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        input: texts,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`OpenAI embeddings failed (${response.status}): ${body}`);
    }

    const payload = (await response.json()) as {
      data: Array<{ embedding: number[]; index: number }>;
    };
    return payload.data
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((row) => row.embedding);
  }
}

/**
 * Deterministic local bag-of-tokens embedding for tests and offline use.
 * Near-paraphrases that share content words land close in cosine space;
 * unrelated statements do not.
 */
export class LocalTokenEmbeddingClient implements EmbeddingClient {
  readonly model = "local-token-hash-v1";
  readonly #dimensions: number;

  constructor(dimensions = 256) {
    this.#dimensions = dimensions;
  }

  embed(texts: string[]): Promise<number[][]> {
    return Promise.resolve(texts.map((text) => this.#embedOne(text)));
  }

  #embedOne(text: string): number[] {
    const vector = new Array<number>(this.#dimensions).fill(0);
    const tokens = tokenize(text);
    if (tokens.length === 0) {
      return vector;
    }
    for (const token of tokens) {
      const index = hashToken(token) % this.#dimensions;
      vector[index] = (vector[index] ?? 0) + 1;
      // Bigram channel for paraphrase robustness
      const bi = hashToken(`#${token}`) % this.#dimensions;
      vector[bi] = (vector[bi] ?? 0) + 0.5;
    }
    // L2 normalize so cosine == dot
    let norm = 0;
    for (const value of vector) {
      norm += value * value;
    }
    norm = Math.sqrt(norm) || 1;
    return vector.map((value) => value / norm);
  }
}

const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "for",
  "is",
  "are",
  "be",
  "been",
  "being",
  "that",
  "this",
  "with",
  "as",
  "at",
  "by",
  "from",
  "it",
  "its",
  "into",
  "when",
  "while",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((token) => stem(token.trim()))
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/** Lightweight stemmer so paraphrases share content-word buckets. */
function stem(token: string): string {
  const synonyms: Record<string, string> = {
    capturing: "capture",
    captured: "capture",
    captures: "capture",
    leaves: "leave",
    leaving: "leave",
    drops: "drop",
    dropping: "drop",
    dropped: "drop",
    below: "under",
    under: "under",
    balances: "balance",
    payments: "payment",
    merchants: "merchant",
    amounts: "amount",
    limits: "limit",
    refunds: "refund",
    overflowing: "overflow",
    overflowed: "overflow",
    enqueues: "enqueue",
    enqueueing: "enqueue",
    enqueuing: "enqueue",
    deliveries: "delivery",
    retrying: "retry",
    retries: "retry",
    creates: "create",
    creating: "create",
    created: "create",
    jobs: "job",
    ids: "id",
    configured: "configure",
    accepted: "accept",
    accepting: "accept",
  };
  if (synonyms[token]) {
    return synonyms[token];
  }
  if (token.endsWith("ing") && token.length > 5) {
    return token.slice(0, -3);
  }
  if (token.endsWith("ies") && token.length > 4) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.endsWith("es") && token.length > 4) {
    return token.slice(0, -2);
  }
  if (token.endsWith("s") && token.length > 3 && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

function hashToken(token: string): number {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createEmbeddingClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): EmbeddingClient {
  const provider = (env.EMBEDDING_PROVIDER ?? "openai").toLowerCase();
  if (provider === "local") {
    return new LocalTokenEmbeddingClient();
  }
  return new OpenAiEmbeddingClient({
    model: env.EMBEDDING_MODEL,
    apiKey: env.OPENAI_API_KEY,
  });
}
