import type { ClaimKind, TargetInput } from "./compiled-test.js";
import {
  capitalize,
  requireComparison,
  slugify,
  stripExtension,
} from "./shared.js";
import type {
  ArgumentSpec,
  ComparisonAssertion,
  ScalarItemSpec,
} from "./spec-schemas.js";

const IT_TITLES: Record<ClaimKind, string> = {
  invariant: "holds for every generated input",
  boundary: "holds at and around the declared bounds",
  ordering: "holds regardless of input order",
  idempotence: "yields identical results when repeated",
};

function tsOptions(entries: [string, string | undefined][]): string {
  const present = entries.filter(
    (entry): entry is [string, string] => entry[1] !== undefined,
  );
  if (present.length === 0) {
    return "";
  }
  return `{ ${present.map(([key, value]) => `${key}: ${value}`).join(", ")} }`;
}

function numeric(value: number | undefined): string | undefined {
  return value === undefined ? undefined : String(value);
}

function scalarArbitrary(spec: ScalarItemSpec, boundary: boolean): string {
  switch (spec.type) {
    case "integer":
    case "float": {
      const factory = spec.type === "integer" ? "fc.integer" : "fc.double";
      const base = `${factory}(${tsOptions([
        ["min", numeric(spec.min)],
        ["max", numeric(spec.max)],
        ["noNaN", spec.type === "float" ? "true" : undefined],
      ])})`;
      if (boundary && spec.min !== undefined && spec.max !== undefined) {
        return `fc.oneof(fc.constantFrom(${spec.min}, ${spec.max}), ${base})`;
      }
      return base;
    }
    case "string":
      return `fc.string(${tsOptions([
        ["minLength", numeric(spec.minLength)],
        ["maxLength", numeric(spec.maxLength)],
      ])})`;
    case "boolean":
      return "fc.boolean()";
  }
}

function argumentArbitrary(argument: ArgumentSpec, boundary: boolean): string {
  if (argument.type === "array") {
    if (argument.items === undefined) {
      throw new Error("internal error: array argument without an items spec");
    }
    const lengthOptions = tsOptions([
      ["minLength", numeric(argument.minLength)],
      ["maxLength", numeric(argument.maxLength)],
    ]);
    const item = scalarArbitrary(argument.items, boundary);
    return lengthOptions === ""
      ? `fc.array(${item})`
      : `fc.array(${item}, ${lengthOptions})`;
  }
  return scalarArbitrary(
    {
      type: argument.type,
      min: argument.min,
      max: argument.max,
      minLength: argument.minLength,
      maxLength: argument.maxLength,
    },
    boundary,
  );
}

function tsLiteral(value: number | string | boolean): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

function expectStatement(
  variable: string,
  assertion: ComparisonAssertion,
): string {
  const subject = variable + assertion.left.slice("result".length);
  const right = tsLiteral(assertion.right);
  switch (assertion.op) {
    case "eq":
      return `expect(${subject}).toStrictEqual(${right});`;
    case "neq":
      return `expect(${subject}).not.toStrictEqual(${right});`;
    case "gt":
      return `expect(${subject}).toBeGreaterThan(${right});`;
    case "gte":
      return `expect(${subject}).toBeGreaterThanOrEqual(${right});`;
    case "lt":
      return `expect(${subject}).toBeLessThan(${right});`;
    case "lte":
      return `expect(${subject}).toBeLessThanOrEqual(${right});`;
  }
}

export function compileToTypeScript(input: TargetInput): {
  fileName: string;
  code: string;
} {
  const fileName = `intentry-claim-${slugify(input.statement)}.test.ts`;
  const moduleSpecifier = `./${stripExtension(input.primaryFile)}`;
  const functionName = input.generator.function;
  const args = input.generator.arguments;
  const boundary = input.kind === "boundary";

  const arbitraryLines: string[] = [];
  const lambdaParams: string[] = [];
  const bodyLines: string[] = [];

  if (input.kind === "ordering") {
    const arrayArg = args.find((argument) => argument.type === "array");
    if (arrayArg === undefined || arrayArg.items === undefined) {
      throw new Error(
        "internal error: ordering claim without a permutable array argument",
      );
    }
    const shuffledName = `shuffled${capitalize(arrayArg.name)}`;
    for (const argument of args) {
      if (argument === arrayArg) {
        arbitraryLines.push(
          "        fc",
          `          ${argumentArbitrary(arrayArg, false).replace(/^fc/, "")}`,
          `          .chain((${arrayArg.name}) =>`,
          "            fc.tuple(",
          `              fc.constant(${arrayArg.name}),`,
          `              fc.shuffledSubarray(${arrayArg.name}, {`,
          `                minLength: ${arrayArg.name}.length,`,
          `                maxLength: ${arrayArg.name}.length,`,
          "              }),",
          "            ),",
          "          ),",
        );
        lambdaParams.push(`[${arrayArg.name}, ${shuffledName}]`);
      } else {
        arbitraryLines.push(`        ${argumentArbitrary(argument, false)},`);
        lambdaParams.push(argument.name);
      }
    }
    const callArgs = args.map((argument) => argument.name).join(", ");
    const shuffledCallArgs = args
      .map((argument) => (argument === arrayArg ? shuffledName : argument.name))
      .join(", ");
    const comparison = requireComparison(input.assertion);
    bodyLines.push(
      `          const result = ${functionName}(${callArgs});`,
      `          const shuffledResult = ${functionName}(${shuffledCallArgs});`,
      `          ${expectStatement("result", comparison)}`,
      `          ${expectStatement("shuffledResult", comparison)}`,
    );
  } else {
    for (const argument of args) {
      arbitraryLines.push(`        ${argumentArbitrary(argument, boundary)},`);
      lambdaParams.push(argument.name);
    }
    const callArgs = args.map((argument) => argument.name).join(", ");
    if (input.kind === "idempotence") {
      bodyLines.push(
        `          const first = ${functionName}(${callArgs});`,
        `          const second = ${functionName}(${callArgs});`,
        "          expect(second).toStrictEqual(first);",
      );
    } else {
      const comparison = requireComparison(input.assertion);
      bodyLines.push(
        `          const result = ${functionName}(${callArgs});`,
        `          ${expectStatement("result", comparison)}`,
      );
    }
  }

  const lines = [
    "// Generated by Intentry. Do not edit by hand.",
    `// Claim (${input.kind}): ${input.statement}`,
    "// Related files:",
    ...input.relatedFiles.map((file) => `//   - ${file}`),
    "",
    'import fc from "fast-check";',
    'import { describe, expect, it } from "vitest";',
    "",
    `import { ${functionName} } from "${moduleSpecifier}";`,
    "",
    `describe(${JSON.stringify(`Intentry claim: ${input.statement}`)}, () => {`,
    `  it(${JSON.stringify(IT_TITLES[input.kind])}, () => {`,
    "    fc.assert(",
    "      fc.property(",
    ...arbitraryLines,
    `        (${lambdaParams.join(", ")}) => {`,
    ...bodyLines,
    "        },",
    "      ),",
    "    );",
    "  });",
    "});",
    "",
  ];

  return { fileName, code: lines.join("\n") };
}
