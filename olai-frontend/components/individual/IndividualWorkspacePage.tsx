import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";

export function IndividualWorkspacePage({
  title,
  subtitle,
  action,
  fill = false,
  wide = false,
  className,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  /** Fill the viewport and let a child region own the scroll. */
  fill?: boolean;
  /** Use a wider content area for dense tables. */
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const hasHeader = Boolean(title || subtitle || action);
  const width = wide ? "max-w-[1600px]" : "max-w-[1200px]";

  return (
    <div
      className={
        fill
          ? `mx-auto flex h-full min-h-0 w-full ${width} flex-col overflow-hidden px-4 py-6 sm:px-6 ${className || ""}`
          : `mx-auto flex w-full ${width} flex-col px-4 py-6 sm:px-6 ${className || ""}`
      }
    >
      {hasHeader ? (
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            {title ? (
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
                {title}
              </h1>
            ) : null}
            {subtitle ? (
              <p className="mt-1 text-sm text-gray-500">{subtitle}</p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function IndividualEmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-white shadow-sm">
        <Icon className="h-7 w-7 text-gray-300" strokeWidth={1.5} />
      </div>
      <p className="text-base font-semibold text-gray-900">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-gray-500">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function IndividualPageLoading() {
  return <SectionLoader className="py-20" />;
}
