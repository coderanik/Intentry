import { auth } from "@/auth";
import { StatusBadge, TrendSparkline } from "@/components/status";
import {
  apiFetch,
  formatRelativeTime,
  type ClaimListItem,
  type ClaimStatus,
} from "@/lib/api";
import Link from "next/link";
import { redirect } from "next/navigation";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return { title: `Repo ${id.slice(0, 8)}` };
}

const FILTERS: Array<{ label: string; value: ClaimStatus | "all" }> = [
  { label: "All", value: "all" },
  { label: "Active", value: "active" },
  { label: "Broken", value: "broken" },
  { label: "Stale", value: "stale" },
  { label: "Untestable", value: "untestable" },
  { label: "Dismissed", value: "dismissed" },
];

export default async function RepoDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const session = await auth();
  if (!session?.accessToken) {
    redirect("/login");
  }

  const { id } = await params;
  const { status } = await searchParams;
  const query =
    status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";

  const data = await apiFetch<{
    repository: { id: string; fullName: string; defaultBranch: string };
    claims: ClaimListItem[];
  }>(`/dashboard/repos/${id}${query}`, session.accessToken);

  const activeFilter = (status as ClaimStatus | undefined) ?? "all";

  return (
    <main>
      <nav className="mb-6 font-mono text-xs text-stone-500">
        <Link href="/repos" className="text-stone-600 hover:text-ink">
          Repositories
        </Link>
        <span className="mx-2 text-stone-300">/</span>
        <span>{data.repository.fullName}</span>
      </nav>

      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-accent">
            Claims
          </p>
          <h1 className="mt-2 font-display text-4xl tracking-tight">
            {data.repository.fullName}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((filter) => {
            const selected =
              filter.value === "all"
                ? activeFilter === "all" || !status
                : activeFilter === filter.value;
            const href =
              filter.value === "all"
                ? `/repos/${id}`
                : `/repos/${id}?status=${filter.value}`;
            return (
              <Link
                key={filter.value}
                href={href}
                className={`rounded-sm px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.1em] no-underline ring-1 ring-inset transition ${
                  selected
                    ? "bg-ink text-paper ring-ink"
                    : "bg-transparent text-stone-600 ring-ink/15 hover:ring-ink/40"
                }`}
              >
                {filter.label}
              </Link>
            );
          })}
        </div>
      </div>

      {data.claims.length === 0 ? (
        <p className="border-y border-ink/10 py-16 text-center text-stone-600">
          No claims match this filter.
        </p>
      ) : (
        <div className="overflow-x-auto border-y border-ink/10">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink/10 font-mono text-[11px] uppercase tracking-[0.1em] text-stone-500">
                <th className="px-0 py-3 font-medium">Statement</th>
                <th className="px-3 py-3 font-medium">Kind</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Trend</th>
                <th className="px-0 py-3 font-medium">Last verified</th>
              </tr>
            </thead>
            <tbody>
              {data.claims.map((claim) => (
                <tr
                  key={claim.id}
                  className="border-b border-ink/5 transition hover:bg-ink/[0.02]"
                >
                  <td className="max-w-md px-0 py-4 align-top">
                    <Link
                      href={`/repos/${id}/claims/${claim.id}`}
                      className="font-medium text-ink no-underline hover:text-accent"
                    >
                      {claim.statement}
                    </Link>
                  </td>
                  <td className="px-3 py-4 align-top font-mono text-xs text-stone-600">
                    {claim.kind}
                  </td>
                  <td className="px-3 py-4 align-top">
                    <StatusBadge status={claim.status} />
                  </td>
                  <td className="px-3 py-4 align-top">
                    <TrendSparkline trend={claim.trend} />
                  </td>
                  <td className="px-0 py-4 align-top font-mono text-xs text-stone-500">
                    {formatRelativeTime(claim.lastVerifiedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
