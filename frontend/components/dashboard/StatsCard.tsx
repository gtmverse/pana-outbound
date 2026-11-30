import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

function parseGrowthTrend(growth) {
  const label = growth ?? "—";
  if (!label || label === "—") {
    return { kind: "neutral", label: "—" };
  }
  if (label === "New") {
    return { kind: "positive", label: "New" };
  }
  if (label === "0%") {
    return { kind: "neutral", label: "0%" };
  }

  const numeric = Number.parseFloat(String(label).replace(/[+%,>]/g, ""));
  if (!Number.isNaN(numeric)) {
    if (numeric === 0) return { kind: "neutral", label };
    if (numeric < 0) return { kind: "negative", label };
    return { kind: "positive", label };
  }

  if (String(label).startsWith("-")) {
    return { kind: "negative", label };
  }
  if (String(label).startsWith("+")) {
    return { kind: "positive", label };
  }
  return { kind: "neutral", label };
}

export default function StatsCard({
  title,
  value,
  subtitle,
  growthPercentage,
  icon: Icon,
  iconBgColor,
}) {
  const { kind, label: growth } = parseGrowthTrend(growthPercentage);
  const showTrend = kind !== "neutral" || growth === "0%";

  return (
    <div
      className={cn(
        "group flex min-w-0 flex-col rounded-2xl border border-gray-200/90 bg-white p-5 shadow-sm",
        "transition-shadow duration-200 hover:shadow-md",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium text-gray-500">{title}</p>
          <p className="text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
            {value}
          </p>
        </div>
        {Icon ? (
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-black/[0.04]"
            style={{ backgroundColor: iconBgColor }}
          >
            <Icon
              className="h-5 w-5 text-gray-800 opacity-90"
              strokeWidth={2}
            />
          </div>
        ) : null}
      </div>

      <div className="mt-4 flex  items-center justify-between gap-2 border-t border-gray-100 pt-4">
        <p className="max-w-[min(100%,14rem)] min-h-[40px] text-xs leading-relaxed text-gray-500">
          {subtitle}
        </p>
        {showTrend && kind !== "neutral" ? (
          <div className="ml-auto flex items-center gap-1">
            <span
              className={cn(
                "text-sm font-semibold tabular-nums",
                kind === "negative" && "text-red-600",
                kind === "positive" && "text-emerald-600",
              )}
            >
              {growth}
            </span>
            {kind === "negative" ? (
              <TrendingDown className="h-4 w-4 shrink-0 text-red-600" />
            ) : (
              <TrendingUp className="h-4 w-4 shrink-0 text-emerald-600" />
            )}
          </div>
        ) : (
          <span className="ml-auto flex items-center gap-1 text-sm font-medium text-gray-400 tabular-nums">
            {growth === "0%" ? (
              <>
                <span>0%</span>
                <Minus className="h-4 w-4 shrink-0" aria-hidden />
              </>
            ) : (
              growth
            )}
          </span>
        )}
      </div>
    </div>
  );
}
