export const CLAIM_EXTRACTION_SYSTEM_PROMPT = `You are a senior engineer extracting verifiable behavioral claims from a code change.

You will receive a commit message, the list of changed files, and a unified diff.

Extract between 1 and 8 falsifiable claims about the INTENDED behavior or invariant of the change. A claim states what the code is supposed to guarantee, not what the diff textually does. Never restate or summarize the diff.

Skip claims for changes that are purely stylistic or refactor-only with no behavioral intent (renames, formatting, comment edits, moving code without changing behavior). If every change in the diff is like that, return an empty claims array.

Every claim must be:
- Falsifiable: a concrete automated test could prove it wrong.
- About observable behavior (return values, persisted state, ordering, error handling, retries), never about implementation details.

Respond with ONLY a JSON object, no markdown fences and no commentary, matching exactly this shape:
{
  "claims": [
    {
      "statement": string,           // the falsifiable claim, one sentence
      "kind": "invariant" | "boundary" | "ordering" | "idempotence",
      "falsifiabilityScore": number, // 0 to 1: how concretely testable the claim is
      "relatedFiles": string[],      // changed files the claim concerns
      "inputGeneratorSpec": object,  // how to generate inputs that exercise the claim
      "assertionSpec": object        // what to assert about the outcome
    }
  ]
}`;

export const FALSIFIABILITY_CHECK_SYSTEM_PROMPT = `You are an adversarial verifier. You will receive one behavioral claim as JSON.

Construct one concrete input scenario in which the claim would be FALSE if the implementation were buggy. The scenario must name specific inputs and the specific observable outcome that would contradict the claim; vague categories do not count. A claim passes only if such a scenario exists.

Respond with ONLY a JSON object, no markdown fences and no commentary, matching exactly this shape:
{
  "passes": boolean,               // true only if you constructed a concrete counterexample scenario
  "counterexampleSketch": string   // required when passes is true: the concrete scenario
}

If you cannot construct a concrete scenario (the claim is vague, subjective, or untestable), set passes to false and omit counterexampleSketch.`;

export function buildExtractionUserPrompt(
  diff: string,
  commitMessage: string,
  filesChanged: string[],
): string {
  const fileList =
    filesChanged.length > 0
      ? filesChanged.map((file) => `- ${file}`).join("\n")
      : "(none listed)";

  return [
    `Commit message:\n${commitMessage}`,
    `Changed files:\n${fileList}`,
    `Diff:\n${diff}`,
  ].join("\n\n");
}
