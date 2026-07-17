import type { ClaimKind, TargetInput } from "./compiled-test.js";
import { requireComparison, slugify, stripExtension } from "./shared.js";
import type {
  ArgumentSpec,
  ComparisonAssertion,
  ScalarItemSpec,
} from "./spec-schemas.js";

const OP_SYMBOLS: Record<ComparisonAssertion["op"], string> = {
  eq: "==",
  neq: "!=",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
};

const KIND_COMMENTS: Record<ClaimKind, string> = {
  invariant: "holds for every generated input",
  boundary: "holds at and around the declared bounds",
  ordering: "holds regardless of input order",
  idempotence: "yields identical results when repeated",
};

function pyOptions(entries: [string, string | undefined][]): string {
  return entries
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `${key}=${value}`)
    .join(", ");
}

function numeric(value: number | undefined): string | undefined {
  return value === undefined ? undefined : String(value);
}

function scalarStrategy(spec: ScalarItemSpec, boundary: boolean): string {
  switch (spec.type) {
    case "integer":
    case "float": {
      const factory = spec.type === "integer" ? "st.integers" : "st.floats";
      const base = `${factory}(${pyOptions([
        ["min_value", numeric(spec.min)],
        ["max_value", numeric(spec.max)],
        ["allow_nan", spec.type === "float" ? "False" : undefined],
      ])})`;
      if (boundary && spec.min !== undefined && spec.max !== undefined) {
        return `st.sampled_from([${spec.min}, ${spec.max}]) | ${base}`;
      }
      return base;
    }
    case "string":
      return `st.text(${pyOptions([
        ["min_size", numeric(spec.minLength)],
        ["max_size", numeric(spec.maxLength)],
      ])})`;
    case "boolean":
      return "st.booleans()";
  }
}

function argumentStrategy(argument: ArgumentSpec, boundary: boolean): string {
  if (argument.type === "array") {
    if (argument.items === undefined) {
      throw new Error("internal error: array argument without an items spec");
    }
    const sizes = pyOptions([
      ["min_size", numeric(argument.minLength)],
      ["max_size", numeric(argument.maxLength)],
    ]);
    const item = scalarStrategy(argument.items, boundary);
    return sizes === "" ? `st.lists(${item})` : `st.lists(${item}, ${sizes})`;
  }
  return scalarStrategy(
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

function pyLiteral(value: number | string | boolean): string {
  if (typeof value === "boolean") {
    return value ? "True" : "False";
  }
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

// "result.balance" becomes 'result["balance"]'; generated tests assume the
// subject function returns a dict for path assertions.
function pyAccess(path: string, variable: string): string {
  const [, ...segments] = path.split(".");
  return segments.reduce(
    (accessor, segment) => `${accessor}["${segment}"]`,
    variable,
  );
}

function assertStatement(
  variable: string,
  assertion: ComparisonAssertion,
): string {
  const subject = pyAccess(assertion.left, variable);
  return `assert ${subject} ${OP_SYMBOLS[assertion.op]} ${pyLiteral(assertion.right)}`;
}

export function compileToPython(input: TargetInput): {
  fileName: string;
  code: string;
} {
  const testName = `test_intentry_claim_${slugify(input.statement).replaceAll("-", "_")}`;
  const fileName = `${testName}.py`;
  const modulePath = stripExtension(input.primaryFile).replaceAll("/", ".");
  const functionName = input.generator.function;
  const args = input.generator.arguments;
  const boundary = input.kind === "boundary";
  const docstring = input.statement.replaceAll('"""', "'''");

  const givenLines: string[] = [];
  const testParams: string[] = [];
  const bodyLines: string[] = [];

  if (input.kind === "ordering") {
    const arrayArg = args.find((argument) => argument.type === "array");
    if (arrayArg === undefined) {
      throw new Error(
        "internal error: ordering claim without a permutable array argument",
      );
    }
    const pairName = `${arrayArg.name}_pair`;
    const shuffledName = `shuffled_${arrayArg.name}`;
    for (const argument of args) {
      if (argument === arrayArg) {
        givenLines.push(
          `    ${pairName}=${argumentStrategy(arrayArg, false)}.flatmap(`,
          `        lambda ${arrayArg.name}: st.tuples(st.just(${arrayArg.name}), st.permutations(${arrayArg.name}))`,
          "    ),",
        );
        testParams.push(pairName);
      } else {
        givenLines.push(
          `    ${argument.name}=${argumentStrategy(argument, false)},`,
        );
        testParams.push(argument.name);
      }
    }
    const callArgs = args.map((argument) => argument.name).join(", ");
    const shuffledCallArgs = args
      .map((argument) =>
        argument === arrayArg ? `list(${shuffledName})` : argument.name,
      )
      .join(", ");
    const comparison = requireComparison(input.assertion);
    bodyLines.push(
      `    ${arrayArg.name}, ${shuffledName} = ${pairName}`,
      `    result = ${functionName}(${callArgs})`,
      `    shuffled_result = ${functionName}(${shuffledCallArgs})`,
      `    ${assertStatement("result", comparison)}`,
      `    ${assertStatement("shuffled_result", comparison)}`,
    );
  } else {
    for (const argument of args) {
      givenLines.push(
        `    ${argument.name}=${argumentStrategy(argument, boundary)},`,
      );
      testParams.push(argument.name);
    }
    const callArgs = args.map((argument) => argument.name).join(", ");
    if (input.kind === "idempotence") {
      bodyLines.push(
        `    first = ${functionName}(${callArgs})`,
        `    second = ${functionName}(${callArgs})`,
        "    assert second == first",
      );
    } else {
      const comparison = requireComparison(input.assertion);
      bodyLines.push(
        `    result = ${functionName}(${callArgs})`,
        `    ${assertStatement("result", comparison)}`,
      );
    }
  }

  const lines = [
    "# Generated by Intentry. Do not edit by hand.",
    `# Claim (${input.kind}): ${input.statement}`,
    `# Expectation: ${KIND_COMMENTS[input.kind]}.`,
    "# Related files:",
    ...input.relatedFiles.map((file) => `#   - ${file}`),
    "",
    "from hypothesis import given",
    "from hypothesis import strategies as st",
    "",
    `from ${modulePath} import ${functionName}`,
    "",
    "",
    "@given(",
    ...givenLines,
    ")",
    `def ${testName}(${testParams.join(", ")}):`,
    `    """${docstring}"""`,
    ...bodyLines,
    "",
  ];

  return { fileName, code: lines.join("\n") };
}
