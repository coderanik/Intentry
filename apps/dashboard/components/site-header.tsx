import { auth, signOut } from "@/auth";
import Link from "next/link";

export async function SiteHeader() {
  const session = await auth();

  return (
    <header className="border-b border-ink/10">
      <div className="mx-auto flex max-w-6xl items-baseline justify-between gap-6 px-6 py-5">
        <Link href="/repos" className="group flex items-baseline gap-3">
          <span className="font-display text-2xl tracking-tight text-ink">
            Intentry
          </span>
          <span className="hidden font-mono text-[11px] uppercase tracking-[0.14em] text-stone-500 sm:inline">
            claim dashboard
          </span>
        </Link>
        <div className="flex items-center gap-4 text-sm text-stone-600">
          {session?.user?.name || session?.user?.email ? (
            <span className="hidden sm:inline">
              {session.user.name ?? session.user.email}
            </span>
          ) : null}
          {session ? (
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/login" });
              }}
            >
              <button
                type="submit"
                className="font-mono text-[11px] uppercase tracking-[0.12em] text-stone-500 transition hover:text-ink"
              >
                Sign out
              </button>
            </form>
          ) : (
            <Link
              href="/login"
              className="font-mono text-[11px] uppercase tracking-[0.12em] text-stone-500 transition hover:text-ink"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
