import { z } from "zod";

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;

const scalarConstraints = {
  min: z.number().optional(),
  max: z.number().optional(),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().nonnegative().optional(),
};

export const scalarItemSpecSchema = z.object({
  type: z.enum(["integer", "float", "string", "boolean"]),
  ...scalarConstraints,
});

export const argumentSpecSchema = z
  .object({
    name: z
      .string()
      .regex(identifier, "argument names must be valid identifiers"),
    type: z.enum(["integer", "float", "string", "boolean", "array"]),
    items: scalarItemSpecSchema.optional(),
    ...scalarConstraints,
  })
  .refine(
    (argument) => argument.type !== "array" || argument.items !== undefined,
    { message: 'array arguments must declare an "items" element spec' },
  );

export const inputGeneratorSpecSchema = z.object({
  function: z.string().regex(identifier, "function must be a valid identifier"),
  arguments: z.array(argumentSpecSchema).min(1),
});

// Restricting the assertion subject to a dot path rooted at "result" keeps
// generated code free of arbitrary injected expressions.
const resultPath = /^result(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

export const assertionSpecSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("comparison"),
    left: z
      .string()
      .regex(resultPath, 'left must be a dot path rooted at "result"'),
    op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte"]),
    right: z.union([z.number(), z.string(), z.boolean()]),
  }),
  z.object({ type: z.literal("equalResults") }),
]);

export type ScalarItemSpec = z.infer<typeof scalarItemSpecSchema>;
export type ArgumentSpec = z.infer<typeof argumentSpecSchema>;
export type InputGeneratorSpec = z.infer<typeof inputGeneratorSpecSchema>;
export type AssertionSpec = z.infer<typeof assertionSpecSchema>;
export type ComparisonAssertion = Extract<
  AssertionSpec,
  { type: "comparison" }
>;
export type ComparisonOp = ComparisonAssertion["op"];
