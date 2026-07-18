import { z } from "zod";

export const claimKindSchema = z.enum([
  "invariant",
  "boundary",
  "ordering",
  "idempotence",
]);

export const claimDraftSchema = z.object({
  statement: z.string().min(1),
  kind: claimKindSchema,
  falsifiabilityScore: z.number().min(0).max(1),
  relatedFiles: z.array(z.string().min(1)),
  inputGeneratorSpec: z.record(z.string(), z.unknown()),
  assertionSpec: z.record(z.string(), z.unknown()),
});

export type ClaimDraft = z.infer<typeof claimDraftSchema>;

export const claimExtractionResponseSchema = z.object({
  claims: z.array(claimDraftSchema).max(8),
});

export const falsifiabilityResponseSchema = z.object({
  passes: z.boolean(),
  counterexampleSketch: z.string().min(1).optional(),
});
