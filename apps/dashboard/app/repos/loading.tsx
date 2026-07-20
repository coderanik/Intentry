import { RepoListSkeleton } from "@/components/skeleton";

export default function ReposLoading() {
  return (
    <main>
      <div className="mb-10 space-y-2">
        <div className="h-3 w-24 animate-pulse rounded-sm bg-stone-200/80" />
        <div className="h-9 w-56 animate-pulse rounded-sm bg-stone-200/80" />
      </div>
      <RepoListSkeleton />
    </main>
  );
}
