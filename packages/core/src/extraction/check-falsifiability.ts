import {
  falsifiabilityResponseSchema,
  type ClaimDraft,
} from "./claim-draft.js";
import { completeWithSchema } from "./json-completion.js";
import type { LlmClient } from "./llm-client.js";
import { createFalsifiabilityClient } from "../config/index.js";
import { FALSIFIABILITY_CHECK_SYSTEM_PROMPT } from "./prompts.js";

export interface FalsifiabilityCheck {
  passes: boolean;
  counterexampleSketch?: string;
}

export async function checkFalsifiability(
  claim: ClaimDraft,
  client: LlmClient = createFalsifiabilityClient(),
): Promise<FalsifiabilityCheck> {
  const response = await completeWithSchema(
    client,
    FALSIFIABILITY_CHECK_SYSTEM_PROMPT,
    `Claim to attack:\n${JSON.stringify(claim, null, 2)}`,
    falsifiabilityResponseSchema,
  );

  if (!response.passes || response.counterexampleSketch === undefined) {
    return { passes: false };
  }

  return { passes: true, counterexampleSketch: response.counterexampleSketch };
}
