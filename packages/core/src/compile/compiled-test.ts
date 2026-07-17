import type { AssertionSpec, InputGeneratorSpec } from "./spec-schemas.js";

export const CLAIM_KINDS = [
  "invariant",
  "boundary",
  "ordering",
  "idempotence",
] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

export const TARGET_LANGUAGES = ["typescript", "python"] as const;
export type TargetLanguage = (typeof TARGET_LANGUAGES)[number];

/** Minimal claim shape the compiler needs; both ClaimDraft and DB rows fit. */
export interface CompilableClaim {
  statement: string;
  kind: string;
  relatedFiles: string[];
  inputGeneratorSpec: unknown;
  assertionSpec: unknown;
}

export type CompiledTest =
  | {
      status: "compiled";
      language: TargetLanguage;
      fileName: string;
      code: string;
    }
  | { status: "untestable"; reason: string };

/** Validated inputs handed to a language target. */
export interface TargetInput {
  statement: string;
  kind: ClaimKind;
  generator: InputGeneratorSpec;
  assertion: AssertionSpec;
  primaryFile: string;
  relatedFiles: string[];
}
