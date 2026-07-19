import { getPrismaClient, type Repository } from "@intentry/db";
import type { RepoRef } from "./types.js";

/**
 * Upserts a Repository row from a GitHub installation. Matching key is
 * (githubInstallationId, owner, name).
 */
export async function upsertRepository(ref: RepoRef): Promise<Repository> {
  const prisma = getPrismaClient();
  const installationId = BigInt(ref.installationId);

  return prisma.repository.upsert({
    where: {
      githubInstallationId_owner_name: {
        githubInstallationId: installationId,
        owner: ref.owner,
        name: ref.name,
      },
    },
    create: {
      githubInstallationId: installationId,
      owner: ref.owner,
      name: ref.name,
      defaultBranch: ref.defaultBranch || "main",
    },
    update: {
      defaultBranch: ref.defaultBranch || "main",
    },
  });
}

export async function findRepository(
  installationId: number | bigint,
  owner: string,
  name: string,
): Promise<Repository | null> {
  return getPrismaClient().repository.findUnique({
    where: {
      githubInstallationId_owner_name: {
        githubInstallationId: BigInt(installationId),
        owner,
        name,
      },
    },
  });
}
