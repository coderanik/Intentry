import {
  claimExtractionResponseSchema,
  type ClaimDraft,
} from "./claim-draft.js";
import { completeWithSchema } from "./json-completion.js";
import type { LlmClient } from "./llm-client.js";
import { createExtractionClient } from "../config/index.js";
import {
  buildExtractionUserPrompt,
  CLAIM_EXTRACTION_SYSTEM_PROMPT,
} from "./prompts.js";

export async function extractClaims(
  diff: string,
  commitMessage: string,
  filesChanged: string[],
  client: LlmClient = createExtractionClient(),
): Promise<ClaimDraft[]> {
  const response = await completeWithSchema(
    client,
    CLAIM_EXTRACTION_SYSTEM_PROMPT,
    buildExtractionUserPrompt(diff, commitMessage, filesChanged),
    claimExtractionResponseSchema,
  );
  return response.claims;
}
