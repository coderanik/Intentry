import { TableSkeleton } from "@/components/skeleton";

export default function RepoDetailLoading() {
  return (
    <main>
      <div className="mb-8 space-y-2">
        <div className="h-3 w-40 animate-pulse rounded-sm bg-stone-200/80" />
        <div className="h-9 w-72 animate-pulse rounded-sm bg-stone-200/80" />
      </div>
      <TableSkeleton rows={6} />
    </main>
  );
}
