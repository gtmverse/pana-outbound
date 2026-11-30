import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import { cn } from "@/lib/utils";

interface ModuleReportShellProps {
  header?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function ModuleReportShell({
  header,
  children,
  className,
}: ModuleReportShellProps) {
  return (
    <div className={cn("space-y-6", className)}>
      {header}
      {children}
    </div>
  );
}

interface ModuleReportKpiGridProps {
  children: ReactNode;
  columns?: 2 | 3 | 4;
  className?: string;
}

export function ModuleReportKpiGrid({
  children,
  columns = 4,
  className,
}: ModuleReportKpiGridProps) {
  const colClass =
    columns === 3
      ? "sm:grid-cols-2 lg:grid-cols-3"
      : columns === 2
        ? "sm:grid-cols-2"
        : "sm:grid-cols-2 xl:grid-cols-4";

  return (
    <div className={cn("grid grid-cols-1 gap-3", colClass, className)}>
      {children}
    </div>
  );
}

interface ModuleReportKpiCardProps {
  label: string;
  value: ReactNode;
  icon?: IconType;
  valueClassName?: string;
  className?: string;
  onClick?: () => void;
}

/** KPI tile — white card, label top-left, icon top-right (matches EventMetricTile). */
export function ModuleReportKpiCard({
  label,
  value,
  icon: Icon,
  valueClassName,
  className,
  onClick,
}: ModuleReportKpiCardProps) {
  const interactive = Boolean(onClick);
  return (
    <div
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      className={cn(
        "rounded-xl border border-gray-200/90 bg-white px-3.5 py-3",
        interactive &&
          "cursor-pointer transition-colors hover:border-gray-300 hover:bg-gray-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        {Icon ? (
          <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
        ) : null}
      </div>
      <p
        className={cn(
          "mt-1.5 text-sm font-semibold tabular-nums text-gray-900",
          valueClassName,
        )}
      >
        {value}
      </p>
    </div>
  );
}
