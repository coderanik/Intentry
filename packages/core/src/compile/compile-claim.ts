import type { ZodError } from "zod";
import {
  CLAIM_KINDS,
  TARGET_LANGUAGES,
  type ClaimKind,
  type CompilableClaim,
  type CompiledTest,
  type TargetInput,
  type TargetLanguage,
} from "./compiled-test.js";
import { compileToPython } from "./python-target.js";
import {
  assertionSpecSchema,
  inputGeneratorSpecSchema,
} from "./spec-schemas.js";
import { compileToTypeScript } from "./typescript-target.js";

export interface CompileClaimOptions {
  logger?: (message: string) => void;
}

function isClaimKind(kind: string): kind is ClaimKind {
  return (CLAIM_KINDS as readonly string[]).includes(kind);
}

function isTargetLanguage(language: string): language is TargetLanguage {
  return (TARGET_LANGUAGES as readonly string[]).includes(language);
}

function summarizeIssues(error: ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

/**
 * Compiles a claim into a runnable property-based test file. Claims whose
 * kind, target language, or specs fall outside the supported templates are
 * marked untestable with a logged reason instead of guessing.
 */
export function compileClaim(
  claim: CompilableClaim,
  targetLanguage: string,
  options: CompileClaimOptions = {},
): CompiledTest {
  const logger =
    options.logger ??
    ((message: string) => {
      console.warn(message);
    });

  const untestable = (reason: string): CompiledTest => {
    logger(
      `[intentry:compile] Claim marked untestable: ${reason} (claim: ${JSON.stringify(claim.statement)})`,
    );
    return { status: "untestable", reason };
  };

  if (!isTargetLanguage(targetLanguage)) {
    return untestable(
      `unsupported target language "${targetLanguage}"; supported languages are ${TARGET_LANGUAGES.join(", ")}`,
    );
  }
  if (!isClaimKind(claim.kind)) {
    return untestable(
      `unsupported claim kind "${claim.kind}"; supported kinds are ${CLAIM_KINDS.join(", ")}`,
    );
  }

  const [primaryFile] = claim.relatedFiles;
  if (primaryFile === undefined) {
    return untestable(
      "claim has no relatedFiles to scope the generated test to",
    );
  }

  const generator = inputGeneratorSpecSchema.safeParse(
    claim.inputGeneratorSpec,
  );
  if (!generator.success) {
    return untestable(
      `inputGeneratorSpec is not compilable: ${summarizeIssues(generator.error)}`,
    );
  }

  const assertion = assertionSpecSchema.safeParse(claim.assertionSpec);
  if (!assertion.success) {
    return untestable(
      `assertionSpec is not compilable: ${summarizeIssues(assertion.error)}`,
    );
  }

  if (claim.kind === "idempotence" && assertion.data.type !== "equalResults") {
    return untestable(
      `idempotence claims must use an assertionSpec of type "equalResults", got "${assertion.data.type}"`,
    );
  }
  if (claim.kind !== "idempotence" && assertion.data.type !== "comparison") {
    return untestable(
      `${claim.kind} claims must use an assertionSpec of type "comparison", got "${assertion.data.type}"`,
    );
  }
  if (
    claim.kind === "ordering" &&
    !generator.data.arguments.some((argument) => argument.type === "array")
  ) {
    return untestable(
      "ordering claims require at least one array argument whose order can be permuted",
    );
  }
  if (
    claim.kind === "boundary" &&
    !generator.data.arguments.some(
      (argument) =>
        (argument.type === "integer" || argument.type === "float") &&
        argument.min !== undefined &&
        argument.max !== undefined,
    )
  ) {
    return untestable(
      "boundary claims require at least one numeric argument with explicit min and max bounds",
    );
  }

  const input: TargetInput = {
    statement: claim.statement.replace(/\s+/g, " ").trim(),
    kind: claim.kind,
    generator: generator.data,
    assertion: assertion.data,
    primaryFile,
    relatedFiles: claim.relatedFiles,
  };

  const { fileName, code } =
    targetLanguage === "typescript"
      ? compileToTypeScript(input)
      : compileToPython(input);

  return { status: "compiled", language: targetLanguage, fileName, code };
}
