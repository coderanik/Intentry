import { auth } from "@/auth";
import { EmptyRepos } from "@/components/empty-repos";
import { apiFetch, formatRelativeTime, type RepoSummary } from "@/lib/api";
import Link from "next/link";
import { redirect } from "next/navigation";

export const metadata = { title: "Repositories" };

export default async function ReposPage() {
  const session = await auth();
  if (!session?.accessToken) {
    redirect("/login");
  }

  const { repos } = await apiFetch<{ repos: RepoSummary[] }>(
    "/dashboard/repos",
    session.accessToken,
  );

  return (
    <main>
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-accent">
            Connected
          </p>
          <h1 className="mt-2 font-display text-4xl tracking-tight">
            Repositories
          </h1>
        </div>
        <p className="font-mono text-xs text-stone-500">
          {repos.length} repo{repos.length === 1 ? "" : "s"}
        </p>
      </div>

      {repos.length === 0 ? (
        <EmptyRepos />
      ) : (
        <ul className="divide-y divide-ink/10 border-y border-ink/10">
          {repos.map((repo) => {
            const total =
              repo.claimCounts.active +
              repo.claimCounts.broken +
              repo.claimCounts.untestable +
              (repo.claimCounts.stale ?? 0);
            return (
              <li key={repo.id}>
                <Link
                  href={`/repos/${repo.id}`}
                  className="group flex flex-col gap-3 py-5 no-underline transition hover:bg-ink/[0.02] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-medium text-ink group-hover:text-accent">
                      {repo.fullName}
                    </p>
                    <p className="mt-1 font-mono text-xs text-stone-500">
                      {repo.defaultBranch}
                      {repo.blockMergeOnBroken ? " · blocks on broken" : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-stone-600">
                    <span>
                      <span className="text-teal-900">
                        {repo.claimCounts.active}
                      </span>{" "}
                      active
                    </span>
                    <span>
                      <span className="text-rose-900">
                        {repo.claimCounts.broken}
                      </span>{" "}
                      broken
                    </span>
                    <span>
                      <span className="text-amber-900">
                        {repo.claimCounts.stale ?? 0}
                      </span>{" "}
                      stale
                    </span>
                    <span>
                      <span className="text-amber-950">
                        {repo.claimCounts.untestable}
                      </span>{" "}
                      untestable
                    </span>
                    <span className="text-stone-400">{total} total</span>
                    <span className="text-stone-500">
                      verified {formatRelativeTime(repo.lastVerificationAt)}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
