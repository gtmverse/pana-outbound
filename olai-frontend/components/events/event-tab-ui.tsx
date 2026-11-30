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
}: {
  label: string;
  value: ReactNode;
  icon?: IconType;
  className?: string;
  valueClassName?: string;
  onClick?: () => void;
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
        recordDetailCardClass,
        "px-3.5 py-3",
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
          "mt-1.5 text-lg font-semibold tabular-nums text-gray-900",
          valueClassName,
        )}
      >
        {value}
      </p>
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
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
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
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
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
      <p className="text-sm font-medium text-gray-900">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-xs text-gray-500">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
