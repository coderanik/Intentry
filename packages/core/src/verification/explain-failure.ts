import type { LlmClient } from "../extraction/llm-client.js";

export const FAILURE_EXPLANATION_SYSTEM_PROMPT = `You are an adversarial verifier reviewing a behavioral claim that just failed its property-based test.

You will receive:
- the claim statement,
- output from the failing test run, including the counterexample input when available,
- the diff between the commit where the claim was authored and the commit being verified.

Explain what likely broke and why, in exactly 2-3 sentences. Reference the concrete change in the diff and the failing input where possible. Do not restate the claim, do not speculate beyond the evidence, and do not suggest fixes.

Respond with only the explanation text: no headings, no JSON, no markdown.`;

export interface FailureContext {
  statement: string;
  failingOutput: string;
  diff: string;
}

export async function explainFailure(
  context: FailureContext,
  client: LlmClient,
): Promise<string> {
  const userPrompt = [
    `Claim statement:\n${context.statement}`,
    `Failing test output (includes the counterexample input when available):\n${context.failingOutput || "(no output captured)"}`,
    `Diff between the claim's authoring commit and the verified commit:\n${context.diff || "(diff unavailable)"}`,
  ].join("\n\n");

  const response = await client.complete({
    system: FAILURE_EXPLANATION_SYSTEM_PROMPT,
    messages: [{ role: "user", content: userPrompt }],
    maxTokens: 512,
  });

  return response.trim();
}
