import type { AssertionSpec, ComparisonAssertion } from "./spec-schemas.js";

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function stripExtension(filePath: string): string {
  return filePath.replace(/^\.\//, "").replace(/\.[A-Za-z0-9]+$/, "");
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function requireComparison(
  assertion: AssertionSpec,
): ComparisonAssertion {
  if (assertion.type !== "comparison") {
    throw new Error(
      "internal error: expected a comparison assertion; compileClaim should have rejected this claim",
    );
  }
  return assertion;
}
