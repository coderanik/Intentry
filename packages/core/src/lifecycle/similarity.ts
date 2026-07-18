/**
 * Cosine similarity in [−1, 1]. Returns 0 for empty or mismatched vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) {
    return 0;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Tuned against the fixed near-duplicate / different pairs in
 * lifecycle.test.ts. Near-duplicates land above this; distinct claims below.
 */
export const DEFAULT_DEDUP_SIMILARITY_THRESHOLD = 0.72;

export function resolveDedupThreshold(
  override?: number,
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (override !== undefined) {
    return override;
  }
  const fromEnv = Number.parseFloat(env.CLAIM_DEDUP_SIMILARITY_THRESHOLD ?? "");
  return Number.isFinite(fromEnv)
    ? fromEnv
    : DEFAULT_DEDUP_SIMILARITY_THRESHOLD;
}
