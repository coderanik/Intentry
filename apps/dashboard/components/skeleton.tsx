export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="animate-pulse space-y-3" aria-hidden>
      <div className="h-4 w-40 rounded-sm bg-stone-200/80" />
      <div className="overflow-hidden rounded-sm border border-stone-200/80">
        <div className="h-10 bg-stone-100/80" />
        {Array.from({ length: rows }).map((_, index) => (
          <div
            key={index}
            className="flex gap-4 border-t border-stone-200/70 px-4 py-4"
          >
            <div className="h-3 flex-1 rounded-sm bg-stone-200/70" />
            <div className="h-3 w-20 rounded-sm bg-stone-200/60" />
            <div className="h-3 w-16 rounded-sm bg-stone-200/60" />
            <div className="h-3 w-24 rounded-sm bg-stone-200/50" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function RepoListSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-hidden>
      {Array.from({ length: 4 }).map((_, index) => (
        <div
          key={index}
          className="flex items-center justify-between border-b border-stone-200/80 py-5"
        >
          <div className="space-y-2">
            <div className="h-4 w-48 rounded-sm bg-stone-200/80" />
            <div className="h-3 w-64 rounded-sm bg-stone-200/50" />
          </div>
          <div className="h-3 w-24 rounded-sm bg-stone-200/60" />
        </div>
      ))}
    </div>
  );
}
