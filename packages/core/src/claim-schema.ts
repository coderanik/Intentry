import { z } from "zod";

export const claimSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  value: z.unknown(),
  evidenceUrl: z.url().optional(),
});

export type ClaimInput = z.infer<typeof claimSchema>;
