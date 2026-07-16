import { PrismaClient } from "@prisma/client";

export {
  ClaimKind,
  ClaimStatus,
  Prisma,
  PrismaClient,
  VerificationResult,
} from "@prisma/client";
export type { Claim, Repository, VerificationRun } from "@prisma/client";

let client: PrismaClient | undefined;

export function getPrismaClient(): PrismaClient {
  client ??= new PrismaClient();
  return client;
}

export const databaseSchemaPath = new URL(
  "../prisma/schema.prisma",
  import.meta.url,
);
