// @ts-nocheck
import Link from "next/link";
import { cn } from "@/lib/utils";

export default function DashboardMiniChartCard({
  title,
  icon: Icon,
  children,
  href,
  linkLabel = "View report →",
  className,
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border border-gray-200/80 bg-white shadow-sm",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-5 py-4">
        <h3 className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-900">
          {Icon ? (
            <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          ) : null}
          <span className="truncate">{title}</span>
        </h3>
        {href ? (
          <Link
            href={href}
            className="shrink-0 text-xs font-medium text-[#8061FF] hover:underline"
          >
            {linkLabel}
          </Link>
        ) : null}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

export function DashboardMiniChartSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "h-[280px] animate-pulse rounded-2xl border border-gray-200/80 bg-gray-100/80",
        className,
      )}
    />
  );
}
