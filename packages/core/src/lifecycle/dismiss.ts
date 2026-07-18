/**
 * Maintainer override: mark a claim dismissed so verification skips it while
 * the row remains for audit history.
 */
export async function dismissClaim(claimId: string): Promise<{
  id: string;
  status: "dismissed";
}> {
  const { getPrismaClient, ClaimStatus } = await import("@intentry/db");
  const prisma = getPrismaClient();

  const existing = await prisma.claim.findUnique({ where: { id: claimId } });
  if (!existing) {
    throw new Error(`Claim ${claimId} not found.`);
  }
  if (existing.status === ClaimStatus.dismissed) {
    return { id: claimId, status: "dismissed" };
  }

  await prisma.claim.update({
    where: { id: claimId },
    data: { status: ClaimStatus.dismissed },
  });

  return { id: claimId, status: "dismissed" };
}

export async function undismissClaim(claimId: string): Promise<{
  id: string;
  status: string;
}> {
  const { getPrismaClient, ClaimStatus } = await import("@intentry/db");
  const prisma = getPrismaClient();

  const existing = await prisma.claim.findUnique({ where: { id: claimId } });
  if (!existing) {
    throw new Error(`Claim ${claimId} not found.`);
  }
  if (existing.status !== ClaimStatus.dismissed) {
    return { id: claimId, status: existing.status };
  }

  const updated = await prisma.claim.update({
    where: { id: claimId },
    data: { status: ClaimStatus.active },
  });
  return { id: updated.id, status: updated.status };
}
