import { auth } from "@/auth";
import { StatusBadge } from "@/components/status";
import {
  apiFetch,
  apiPost,
  formatRelativeTime,
  shortSha,
  type ClaimDetailResponse,
} from "@/lib/api";
import Link from "next/link";
import { redirect } from "next/navigation";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; claimId: string }>;
}) {
  const { claimId } = await params;
  return { title: `Claim ${claimId.slice(0, 8)}` };
}

export default async function ClaimDetailPage({
  params,
}: {
  params: Promise<{ id: string; claimId: string }>;
}) {
  const session = await auth();
  if (!session?.accessToken) {
    redirect("/login");
  }

  const { id, claimId } = await params;
  const accessToken = session.accessToken;
  const data = await apiFetch<ClaimDetailResponse>(
    `/dashboard/repos/${id}/claims/${claimId}`,
    accessToken,
  );

  const { claim, repository, compiledTest, authoringDiff, verificationRuns } =
    data;

  return (
    <main className="space-y-12">
      <nav className="font-mono text-xs text-stone-500">
        <Link href="/repos" className="text-stone-600 hover:text-ink">
          Repositories
        </Link>
        <span className="mx-2 text-stone-300">/</span>
        <Link
          href={`/repos/${repository.id}`}
          className="text-stone-600 hover:text-ink"
        >
          {repository.fullName}
        </Link>
        <span className="mx-2 text-stone-300">/</span>
        <span>claim</span>
      </nav>

      <header className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={claim.status} />
          <span className="font-mono text-xs uppercase tracking-[0.1em] text-stone-500">
            {claim.kind}
          </span>
        </div>
        <h1 className="mt-4 font-display text-3xl leading-snug tracking-tight sm:text-4xl">
          {claim.statement}
        </h1>
        {claim.status === "stale" ? (
          <p className="mt-3 text-sm text-amber-900">
            Flagged for review: related files have not been touched recently and
            this claim has not been freshly re-verified.
          </p>
        ) : null}
        {claim.supersededByClaimId ? (
          <p className="mt-3 font-mono text-xs text-stone-500">
            Superseded by{" "}
            <Link
              href={`/repos/${repository.id}/claims/${claim.supersededByClaimId}`}
              className="text-accent"
            >
              {claim.supersededByClaimId}
            </Link>
          </p>
        ) : null}
        <dl className="mt-6 grid gap-3 font-mono text-xs text-stone-600 sm:grid-cols-2">
          <div>
            <dt className="text-stone-400">Authored at</dt>
            <dd className="mt-1">{shortSha(claim.commitSha)}</dd>
          </div>
          <div>
            <dt className="text-stone-400">Last verified</dt>
            <dd className="mt-1">{formatRelativeTime(claim.lastVerifiedAt)}</dd>
          </div>
          <div>
            <dt className="text-stone-400">Authoring model</dt>
            <dd className="mt-1">{claim.authoringModel}</dd>
          </div>
          <div>
            <dt className="text-stone-400">Verifier model</dt>
            <dd className="mt-1">{claim.verifierModel}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-stone-400">Related files</dt>
            <dd className="mt-1 break-all">
              {claim.relatedFiles.length > 0
                ? claim.relatedFiles.join(", ")
                : "—"}
            </dd>
          </div>
        </dl>

        {claim.status !== "dismissed" ? (
          <form
            className="mt-8"
            action={async () => {
              "use server";
              await apiPost(
                `/dashboard/repos/${id}/claims/${claimId}/dismiss`,
                accessToken,
              );
              redirect(`/repos/${id}/claims/${claimId}`);
            }}
          >
            <button
              type="submit"
              className="rounded-sm ring-1 ring-inset ring-ink/20 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-stone-600 transition hover:bg-ink/5 hover:text-ink"
            >
              Dismiss claim
            </button>
            <p className="mt-2 max-w-md text-xs text-stone-500">
              Use when the extractor was wrong — dismissed claims stay in
              history but are no longer verified.
            </p>
          </form>
        ) : (
          <p className="mt-8 font-mono text-xs text-stone-500">
            This claim was dismissed by a maintainer.
          </p>
        )}
      </header>

      <section>
        <h2 className="font-display text-2xl tracking-tight">Compiled test</h2>
        {"code" in compiledTest ? (
          <>
            <p className="mt-2 font-mono text-xs text-stone-500">
              {compiledTest.fileName} · {compiledTest.language}
            </p>
            <pre className="mt-4 overflow-x-auto rounded-sm bg-ink px-4 py-4 font-mono text-[12px] leading-relaxed text-paper">
              <code>{compiledTest.code}</code>
            </pre>
          </>
        ) : (
          <p className="mt-3 text-stone-600">
            Untestable: {compiledTest.reason}
          </p>
        )}
      </section>

      <section>
        <h2 className="font-display text-2xl tracking-tight">
          Authoring commit diff
        </h2>
        <p className="mt-2 font-mono text-xs text-stone-500">
          {shortSha(claim.commitSha)} — the change that created this claim
        </p>
        <pre className="mt-4 max-h-[28rem] overflow-auto rounded-sm border border-ink/10 bg-wash/60 px-4 py-4 font-mono text-[12px] leading-relaxed text-stone-700">
          <code>{authoringDiff || "(empty diff)"}</code>
        </pre>
      </section>

      <section>
        <h2 className="font-display text-2xl tracking-tight">
          Verification history
        </h2>
        {verificationRuns.length === 0 ? (
          <p className="mt-4 text-stone-600">No verification runs yet.</p>
        ) : (
          <ol className="mt-6 space-y-6 border-l border-ink/15 pl-6">
            {verificationRuns.map((run) => (
              <li key={run.id} className="relative">
                <span
                  className={`absolute -left-[1.625rem] top-1.5 size-2.5 rounded-full ${
                    run.result === "passed"
                      ? "bg-teal-900"
                      : run.result === "failed"
                        ? "bg-rose-900"
                        : "bg-amber-900"
                  }`}
                />
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-mono text-xs uppercase tracking-[0.1em]">
                    {run.result}
                  </span>
                  <span className="font-mono text-xs text-stone-500">
                    {shortSha(run.commitSha)} · {run.durationMs}ms ·{" "}
                    {formatRelativeTime(run.createdAt)}
                  </span>
                </div>
                {run.explanation ? (
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">
                    {run.explanation}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
