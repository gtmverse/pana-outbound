import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import { cn } from "@/lib/utils";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
  recordDetailEmptyStateClass,
} from "@/lib/record-detail-ui";

export function EventMetricTile({
  label,
  value,
  icon: Icon,
  className,
  valueClassName,
  onClick,
  sublabel,
  badge,
  trend,
}: {
  label: string;
  value: ReactNode;
  icon?: any;
  className?: string;
  valueClassName?: string;
  onClick?: () => void;
  sublabel?: ReactNode;
  badge?: ReactNode;
  trend?: { value: string; positive?: boolean };
}) {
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
        "group relative overflow-hidden rounded-xl border border-gray-200/90 bg-white dark:border-border dark:bg-card p-3.5 shadow-xs transition-all duration-200",
        interactive &&
          "cursor-pointer hover:border-gray-300 dark:hover:border-border/80 hover:shadow-md hover:bg-gray-50/50 dark:hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-gray-500 dark:text-gray-400 tracking-tight">{label}</p>
        <div className="flex items-center gap-1.5">
          {badge}
          {Icon ? (
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-50 text-gray-400 dark:bg-muted dark:text-gray-400 group-hover:bg-primary/10 group-hover:text-primary transition-colors">
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </div>
          ) : null}
        </div>
      </div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <p
          className={cn(
            "text-xl font-bold tracking-tight tabular-nums text-gray-900 dark:text-gray-100",
            valueClassName,
          )}
        >
          {value}
        </p>
        {trend && (
          <span className={cn("text-xs font-medium", trend.positive ? "text-emerald-600 dark:text-emerald-400" : "text-gray-500 dark:text-gray-400")}>
            {trend.value}
          </span>
        )}
      </div>
      {sublabel ? (
        <p className="mt-1 text-[11px] text-gray-400 dark:text-gray-500 font-normal truncate">{sublabel}</p>
      ) : null}
    </div>
  );
}

export function EventMetricGrid({
  children,
  columns = 4,
  className,
}: {
  children: ReactNode;
  columns?: 2 | 3 | 4 | 5;
  className?: string;
}) {
  const colClass =
    columns === 5
      ? "sm:grid-cols-2 lg:grid-cols-5"
      : columns === 4
        ? "sm:grid-cols-2 lg:grid-cols-4"
        : columns === 3
          ? "sm:grid-cols-2 lg:grid-cols-3"
          : "sm:grid-cols-2";

  return (
    <div className={cn("grid grid-cols-1 gap-3", colClass, className)}>
      {children}
    </div>
  );
}

export function EventTabToolbar({
  title,
  actions,
}: {
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export function EventTabSection({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(recordDetailCardClass, className)}
    >
      {title ? (
        <div className={cn("flex items-center justify-between px-4 py-3", recordDetailCardHeaderClass)}>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
          {action}
        </div>
      ) : null}
      <div className={title ? "px-4 py-3" : "p-4"}>{children}</div>
    </section>
  );
}

export function EventTabEmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 py-12 text-center",
        recordDetailEmptyStateClass,
        className,
      )}
    >
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-xs text-gray-500 dark:text-gray-400">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
