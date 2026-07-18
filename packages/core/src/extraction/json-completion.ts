import type { ZodType } from "zod";
import type { LlmClient, LlmMessage } from "./llm-client.js";

function stripCodeFence(text: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  return (fenced?.[1] ?? text).trim();
}

/**
 * Requests a completion and validates it against a zod schema. On invalid
 * output, retries exactly once with the validation error fed back to the
 * model, then throws.
 */
export async function completeWithSchema<T>(
  client: LlmClient,
  system: string,
  userPrompt: string,
  schema: ZodType<T>,
): Promise<T> {
  const messages: LlmMessage[] = [{ role: "user", content: userPrompt }];
  let lastError = "";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const raw = await client.complete({ system, messages });

    try {
      return schema.parse(JSON.parse(stripCodeFence(raw)));
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      messages.push(
        { role: "assistant", content: raw },
        {
          role: "user",
          content: `Your previous response was invalid: ${lastError}\nRespond again with only the corrected JSON object and no other text.`,
        },
      );
    }
  }

  throw new Error(`LLM returned invalid JSON after one retry: ${lastError}`);
}
