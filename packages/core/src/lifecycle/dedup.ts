import type { EmbeddingClient } from "./embedding-client.js";
import { cosineSimilarity, resolveDedupThreshold } from "./similarity.js";

export interface DedupCandidate {
  id: string;
  statement: string;
  relatedFiles: string[];
  status: string;
}

export interface DedupMatch {
  existing: DedupCandidate;
  similarity: number;
}

export function relatedFilesOverlap(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) {
    return false;
  }
  const set = new Set(a);
  return b.some((file) => set.has(file));
}

/**
 * Among active claims that share at least one relatedFile, return the best
 * embedding-similarity match for `statement` if it clears the threshold.
 */
export async function findDuplicateClaim(
  statement: string,
  relatedFiles: string[],
  activeClaims: DedupCandidate[],
  embeddings: EmbeddingClient,
  similarityThreshold?: number,
): Promise<DedupMatch | null> {
  const threshold = resolveDedupThreshold(similarityThreshold);
  const overlapping = activeClaims.filter(
    (claim) =>
      (claim.status === "active" ||
        claim.status === "broken" ||
        claim.status === "stale") &&
      relatedFilesOverlap(claim.relatedFiles, relatedFiles),
  );
  if (overlapping.length === 0) {
    return null;
  }

  const texts = [statement, ...overlapping.map((claim) => claim.statement)];
  const vectors = await embeddings.embed(texts);
  const query = vectors[0];
  if (!query) {
    return null;
  }

  let best: DedupMatch | null = null;
  for (let i = 0; i < overlapping.length; i += 1) {
    const vector = vectors[i + 1];
    const existing = overlapping[i];
    if (!vector || !existing) {
      continue;
    }
    const similarity = cosineSimilarity(query, vector);
    if (
      similarity >= threshold &&
      (best === null || similarity > best.similarity)
    ) {
      best = { existing, similarity };
    }
  }
  return best;
}
