import { TableSkeleton } from "@/components/skeleton";

export default function ClaimDetailLoading() {
  return (
    <main className="space-y-8">
      <div className="space-y-3">
        <div className="h-3 w-24 animate-pulse rounded-sm bg-stone-200/80" />
        <div className="h-10 w-full max-w-xl animate-pulse rounded-sm bg-stone-200/80" />
        <div className="h-3 w-80 animate-pulse rounded-sm bg-stone-200/60" />
      </div>
      <TableSkeleton rows={3} />
    </main>
  );
}
