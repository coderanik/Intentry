import Link from "next/link";

export function EmptyRepos() {
  const installUrl = process.env.GITHUB_APP_INSTALL_URL;

  return (
    <section className="mx-auto max-w-xl py-20 text-center">
      <p className="font-display text-3xl tracking-tight text-ink">
        No repos connected yet
      </p>
      <p className="mt-3 text-base leading-relaxed text-stone-600">
        Install the Intentry GitHub App on a repository to start extracting and
        verifying claims.
      </p>
      {installUrl ? (
        <Link
          href={installUrl}
          className="mt-8 inline-flex items-center justify-center rounded-sm bg-ink px-5 py-2.5 text-sm font-medium text-paper no-underline transition hover:bg-ink/90"
        >
          Install the GitHub App
        </Link>
      ) : (
        <p className="mt-8 font-mono text-xs text-stone-500">
          Set GITHUB_APP_INSTALL_URL to show an install button.
        </p>
      )}
    </section>
  );
}
