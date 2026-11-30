import type { ReactNode } from "react";
import Link from "next/link";
import { HiOutlineChevronLeft } from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function budgetFormInputClass(hasError = false) {
  return cn(
    "h-9 w-full rounded-md border bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2",
    hasError
      ? "border-red-300 focus:border-red-300 focus:ring-red-100"
      : "border-[#e5e7eb] focus:border-gray-300 focus:ring-gray-100",
  );
}

export const BUDGET_FORM_LABEL_CLASS =
  "mb-1.5 block text-xs font-medium text-gray-600";

export function BudgetFormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-[#e5e7eb] bg-white p-5">
      <div className="mb-4 border-b border-gray-100 pb-3">
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        {description ? (
          <p className="mt-0.5 text-xs text-gray-500">{description}</p>
        ) : null}
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

interface BudgetFormShellProps {
  title: string;
  backHref: string;
  onCancel: () => void;
  submitLabel: string;
  loading?: boolean;
  submitDisabled?: boolean;
  submitFormId?: string;
  children: ReactNode;
}

export function BudgetFormShell({
  title,
  backHref,
  onCancel,
  submitLabel,
  loading = false,
  submitDisabled = false,
  submitFormId = "budget-form-inner",
  children,
}: BudgetFormShellProps) {
  const pageInset = "px-5 sm:px-6 md:px-10";

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <header className="sticky top-0 z-40 shrink-0 border-b border-[#e5e7eb] bg-white">
        <div
          className={cn(
            pageInset,
            "flex h-14 items-center justify-between gap-4",
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <Link
              href={backHref}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
              aria-label="Go back"
            >
              <HiOutlineChevronLeft className="h-4 w-4" />
            </Link>
            <h1 className="truncate text-sm font-semibold leading-none text-gray-900">
              {title}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              className="h-9 border-[#e5e7eb] px-4 text-sm text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={submitFormId}
              disabled={loading || submitDisabled}
              className="h-9 px-4 text-sm font-semibold"
            >
              {loading ? "Saving…" : submitLabel}
            </Button>
          </div>
        </div>
      </header>

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto bg-gray-50/40 py-6",
          pageInset,
        )}
      >
        <div className="mx-auto max-w-2xl space-y-6">{children}</div>
      </div>
    </div>
  );
}
