import { auth, signIn } from "@/auth";
import { redirect } from "next/navigation";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const session = await auth();
  if (session?.accessToken) {
    redirect("/repos");
  }

  const params = await searchParams;
  const callbackUrl = params.callbackUrl || "/repos";

  return (
    <main className="mx-auto flex max-w-md flex-col items-start gap-8 py-16">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-accent">
          Sign in
        </p>
        <h1 className="mt-3 font-display text-4xl tracking-tight text-ink">
          Intentry
        </h1>
        <p className="mt-3 text-base leading-relaxed text-stone-600">
          Use GitHub OAuth. Access is limited to repositories covered by your
          Intentry GitHub App installation.
        </p>
      </div>
      <form
        action={async () => {
          "use server";
          await signIn("github", { redirectTo: callbackUrl });
        }}
      >
        <button
          type="submit"
          className="rounded-sm bg-ink px-5 py-2.5 text-sm font-medium text-paper transition hover:bg-ink/90"
        >
          Continue with GitHub
        </button>
      </form>
    </main>
  );
}
