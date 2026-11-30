import { useEffect, useState, type ReactNode } from "react";
import type { IconType } from "react-icons";
import { FormShellBackButton } from "@/components/forms/form-shell-back-button";
import {
  HiOutlineCurrencyDollar,
  HiOutlineDocumentText,
  HiOutlineTag,
  HiOutlineCalendarDays,
} from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const EXPENSE_FORM_STEPS = [
  { id: 0, label: "Expense details", icon: HiOutlineCurrencyDollar },
  { id: 1, label: "Invoices", icon: HiOutlineDocumentText },
  { id: 2, label: "Classification", icon: HiOutlineTag },
  { id: 3, label: "Period & notes", icon: HiOutlineCalendarDays },
] as const;

export function expenseFormInputClass(hasError = false) {
  return cn(
    "h-9 w-full rounded-md border bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2",
    hasError
      ? "border-red-300 focus:border-red-300 focus:ring-red-100"
      : "border-gray-200 focus:border-gray-300 focus:ring-gray-100",
  );
}

export const EXPENSE_FORM_LABEL_CLASS =
  "mb-1.5 block text-xs font-medium text-gray-600";

export function ExpenseFormSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[#e5e7eb] bg-white p-5",
        className,
      )}
    >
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

export function scrollToExpenseFormSection(id: number) {
  const element = document.getElementById(`expense-section-${id}`);
  const scrollContainer = document.getElementById("expense-scroll-container");
  if (!element || !scrollContainer) return;

  const containerRect = scrollContainer.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const top =
    scrollContainer.scrollTop + elementRect.top - containerRect.top - 16;

  scrollContainer.scrollTo({
    top: Math.max(0, top),
    behavior: "smooth",
  });
}

interface ExpenseFormShellProps {
  title: string;
  backHref: string;
  onBack?: () => void;
  onCancel: () => void;
  submitLabel: string;
  loading?: boolean;
  submitDisabled?: boolean;
  submitFormId?: string;
  onSubmit?: () => void;
  ready?: boolean;
  banner?: ReactNode;
  children: ReactNode;
}

export function ExpenseFormShell({
  title,
  backHref,
  onBack,
  onCancel,
  submitLabel,
  loading = false,
  submitDisabled = false,
  submitFormId = "expense-form-inner",
  onSubmit,
  ready = true,
  banner,
  children,
}: ExpenseFormShellProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const pageInset = "px-5 sm:px-6 md:px-10";

  useEffect(() => {
    if (!ready) return;
    const scrollContainer = document.getElementById("expense-scroll-container");
    if (!scrollContainer) return;

    const handleScroll = () => {
      const sections = EXPENSE_FORM_STEPS.map((step) =>
        document.getElementById(`expense-section-${step.id}`),
      ).filter(Boolean) as HTMLElement[];

      if (sections.length === 0) return;

      const containerRect = scrollContainer.getBoundingClientRect();
      const threshold = containerRect.top + 96;

      let activeSection = EXPENSE_FORM_STEPS[0]?.id ?? 0;

      sections.forEach((section) => {
        const rect = section.getBoundingClientRect();
        if (rect.top <= threshold) {
          const idMatch = section.id.match(/expense-section-(\d+)/);
          if (idMatch) activeSection = parseInt(idMatch[1], 10);
        }
      });

      const maxScroll =
        scrollContainer.scrollHeight - scrollContainer.clientHeight;
      const lastStepId = EXPENSE_FORM_STEPS[EXPENSE_FORM_STEPS.length - 1]?.id;
      if (scrollContainer.scrollTop >= maxScroll - 20 && lastStepId != null) {
        activeSection = lastStepId;
      }

      setCurrentStep(activeSection);
    };

    scrollContainer.addEventListener("scroll", handleScroll);
    handleScroll();
    return () => scrollContainer.removeEventListener("scroll", handleScroll);
  }, [ready]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="sticky top-0 z-40 shrink-0 border-b border-[#e5e7eb] bg-white">
        <div
          className={cn(
            pageInset,
            "flex h-14 items-center justify-between gap-4",
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <FormShellBackButton backHref={backHref} onBack={onBack} />
            <h1 className="truncate text-sm font-semibold leading-none text-gray-900">
              {title}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              className="h-9 border-gray-200 px-4 text-sm"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={submitFormId}
              disabled={loading || submitDisabled}
              className="h-9 px-4 text-sm"
            >
              {loading ? "Saving…" : submitLabel}
            </Button>
          </div>
        </div>
      </header>

      <nav
        className={cn(
          pageInset,
          "flex shrink-0 gap-1 overflow-x-auto border-b border-gray-100 py-2 md:hidden",
        )}
      >
        {EXPENSE_FORM_STEPS.map((step) => {
          const Icon = step.icon as IconType;
          const isActive = currentStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => scrollToExpenseFormSection(step.id)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors",
                isActive
                  ? "bg-gray-100 font-medium text-gray-900"
                  : "text-gray-500 hover:bg-gray-50",
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {step.label}
            </button>
          );
        })}
      </nav>

      <div className={cn("flex min-h-0 flex-1 bg-gray-50/40", pageInset)}>
        <aside className="hidden w-48 shrink-0 self-start py-6 pr-8 md:block lg:w-52">
          <nav className="sticky top-0 space-y-0.5">
            {EXPENSE_FORM_STEPS.map((step) => {
              const Icon = step.icon as IconType;
              const isActive = currentStep === step.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => scrollToExpenseFormSection(step.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors",
                    isActive
                      ? "bg-gray-100 font-medium text-gray-900"
                      : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="leading-snug">{step.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div
          id="expense-scroll-container"
          className="min-h-0 flex-1 overflow-y-auto py-4 sm:py-6"
        >
          {banner ? <div className="mx-auto mb-4 max-w-2xl">{banner}</div> : null}
          <div id="expense-form" className="mx-auto max-w-2xl space-y-6">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ExpenseFormSectionWrapper({
  id,
  children,
}: {
  id: number;
  children: ReactNode;
}) {
  return (
    <section id={`expense-section-${id}`} className="scroll-mt-20 space-y-4">
      {children}
    </section>
  );
}
