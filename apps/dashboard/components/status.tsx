import type { ClaimStatus, VerificationResult } from "@/lib/api";

const STATUS_STYLES: Record<ClaimStatus, string> = {
  active: "bg-teal-950/10 text-teal-900 ring-teal-900/15",
  broken: "bg-rose-950/10 text-rose-900 ring-rose-900/15",
  untestable: "bg-amber-950/10 text-amber-950 ring-amber-900/15",
  superseded: "bg-stone-900/5 text-stone-600 ring-stone-900/10",
  stale: "bg-amber-950/10 text-amber-900 ring-amber-900/20",
  dismissed: "bg-stone-900/5 text-stone-500 ring-stone-900/10",
};

export function StatusBadge({ status }: { status: ClaimStatus | string }) {
  const style =
    STATUS_STYLES[status as ClaimStatus] ?? STATUS_STYLES.superseded;
  return (
    <span
      className={`inline-flex items-center rounded-sm px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.08em] ring-1 ring-inset ${style}`}
    >
      {status}
    </span>
  );
}

const RESULT_COLOR: Record<VerificationResult, string> = {
  passed: "#0f766e",
  failed: "#be123c",
  error: "#a16207",
};

/** Tiny SVG sparkline of recent verification outcomes (oldest → newest). */
export function TrendSparkline({
  trend,
  className = "",
}: {
  trend: VerificationResult[];
  className?: string;
}) {
  if (trend.length === 0) {
    return (
      <span className={`font-mono text-xs text-stone-400 ${className}`}>
        no runs
      </span>
    );
  }

  const width = Math.max(48, trend.length * 4);
  const height = 18;
  const mid = height / 2;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      aria-label={`Trend: ${trend.join(", ")}`}
      role="img"
    >
      {trend.map((result, index) => {
        const x = index * 4 + 1.5;
        const y =
          result === "passed" ? mid - 5 : result === "failed" ? mid + 5 : mid;
        return (
          <circle
            key={`${index}-${result}`}
            cx={x}
            cy={y}
            r={1.6}
            fill={RESULT_COLOR[result]}
          />
        );
      })}
    </svg>
  );
}
