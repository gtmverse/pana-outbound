import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import { cn } from "@/lib/utils";

interface ModuleReportChartCardProps {
  title: string;
  icon?: IconType;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function ModuleReportChartCard({
  title,
  icon: Icon,
  children,
  action,
  className,
}: ModuleReportChartCardProps) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-[#e5e7eb] bg-white",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#e5e7eb] px-4 py-3">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-medium text-gray-700">
          {Icon ? (
            <Icon className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          ) : null}
          <span className="truncate">{title}</span>
        </h3>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

export function ModuleReportChartEmpty({ message = "No data in this period" }: { message?: string }) {
  return (
    <div className="flex h-[220px] items-center justify-center rounded-lg bg-gray-50 text-sm text-gray-400">
      {message}
    </div>
  );
}
