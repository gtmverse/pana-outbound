import { useEffect, useState, type ReactNode } from "react";
import type { IconType } from "react-icons";
import { FormShellBackButton } from "@/components/forms/form-shell-back-button";
import {
  HiOutlineBriefcase,
  HiOutlineBuildingOffice2,
  HiOutlineChartBar,
  HiOutlineSignal,
  HiOutlineUser,
} from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type LeadFormStep = {
  id: number;
  label: string;
  icon: IconType;
};

export const LEAD_FORM_STEP_IDS = {
  contact: 0,
  company: 1,
  qualification: 2,
  followUp: 3,
  preEventSignals: 4,
} as const;

export const PRE_EVENT_SIGNALS_FORM_STEP: LeadFormStep = {
  id: LEAD_FORM_STEP_IDS.preEventSignals,
  label: "Pre-event signals",
  icon: HiOutlineSignal,
};

export function buildLeadFormSteps(options?: {
  includePreEventSignals?: boolean;
}): LeadFormStep[] {
  return [
    {
      id: LEAD_FORM_STEP_IDS.contact,
      label: "Contact & Social",
      icon: HiOutlineUser,
    },
    ...(options?.includePreEventSignals ? [PRE_EVENT_SIGNALS_FORM_STEP] : []),
    {
      id: LEAD_FORM_STEP_IDS.company,
      label: "Company Details",
      icon: HiOutlineBuildingOffice2,
    },
    {
      id: LEAD_FORM_STEP_IDS.qualification,
      label: "Qualification",
      icon: HiOutlineChartBar,
    },
    {
      id: LEAD_FORM_STEP_IDS.followUp,
      label: "Follow-up",
      icon: HiOutlineBriefcase,
    },
  ];
}

export const LEAD_FORM_STEPS = buildLeadFormSteps();

export function leadFormInputClass(hasError = false) {
  return cn(
    "h-9 w-full rounded-md border bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2",
    hasError
      ? "border-red-300 focus:border-red-300 focus:ring-red-100"
      : "border-gray-200 focus:border-gray-300 focus:ring-gray-100",
  );
}

export const LEAD_FORM_LABEL_CLASS =
  "mb-1.5 block text-xs font-medium text-gray-600";

export function leadFormSelectButtonClass(disabled = false) {
  return cn(
    "flex h-9 w-full items-center justify-between rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-900 transition-colors hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-100",
    disabled && "cursor-not-allowed bg-gray-50 opacity-60",
  );
}

export function LeadFormSection({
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

export function LeadFormSubheading({ children }: { children: ReactNode }) {
  return (
    <p className="border-t border-gray-100 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
      {children}
    </p>
  );
}

export function scrollToLeadFormSection(id: number) {
  const element = document.getElementById(`section-${id}`);
  const scrollContainer = document.getElementById("scroll-container");
  if (element && scrollContainer) {
    scrollContainer.scrollTo({
      top: element.offsetTop - 80,
      behavior: "smooth",
    });
  }
}

interface LeadFormShellProps {
  title: string;
  backHref: string;
  onBack?: () => void;
  onCancel: () => void;
  submitLabel: string;
  loading?: boolean;
  submitDisabled?: boolean;
  onSubmit: () => void;
  ready?: boolean;
  steps?: LeadFormStep[];
  children: ReactNode;
}

export function LeadFormShell({
  title,
  backHref,
  onBack,
  onCancel,
  submitLabel,
  loading = false,
  submitDisabled = false,
  onSubmit,
  ready = true,
  steps = LEAD_FORM_STEPS,
  children,
}: LeadFormShellProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const pageInset = "px-5 sm:px-6 md:px-10";

  useEffect(() => {
    if (!ready) return;
    const scrollContainer = document.getElementById("scroll-container");
    if (!scrollContainer) return;

    const handleScroll = () => {
      const sections = steps
        .map((step) => ({
          stepId: step.id,
          element: document.getElementById(`section-${step.id}`),
        }))
        .filter((entry): entry is { stepId: number; element: HTMLElement } =>
          Boolean(entry.element),
        );

      if (sections.length === 0) return;

      let activeStepId = sections[0].stepId;
      let maxVisibility = 0;

      sections.forEach(({ stepId, element }) => {
        const rect = element.getBoundingClientRect();
        const containerRect = scrollContainer.getBoundingClientRect();
        const visibleTop = Math.max(rect.top, containerRect.top);
        const visibleBottom = Math.min(rect.bottom, containerRect.bottom);
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);

        if (visibleHeight > maxVisibility) {
          maxVisibility = visibleHeight;
          activeStepId = stepId;
        }
      });

      setCurrentStep(activeStepId);
    };

    scrollContainer.addEventListener("scroll", handleScroll);
    handleScroll();
    return () => scrollContainer.removeEventListener("scroll", handleScroll);
  }, [ready, steps]);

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
              type="button"
              onClick={onSubmit}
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
          "flex shrink-0 gap-1 overflow-x-auto py-2 md:hidden",
        )}
      >
        {steps.map((step) => {
          const Icon = step.icon as IconType;
          const isActive = currentStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => scrollToLeadFormSection(step.id)}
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
        <aside className="hidden w-48 shrink-0 py-6 pr-8 md:block lg:w-52">
          <nav className="space-y-0.5">
            {steps.map((step) => {
              const Icon = step.icon as IconType;
              const isActive = currentStep === step.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => scrollToLeadFormSection(step.id)}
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
          id="scroll-container"
          className="min-h-0 flex-1 overflow-y-auto py-4 sm:py-6"
        >
          <form id="lead-form" className="mx-auto max-w-2xl space-y-6">
            {children}
          </form>
        </div>
      </div>
    </div>
  );
}

export function LeadFormSectionWrapper({
  id,
  children,
}: {
  id: number;
  children: ReactNode;
}) {
  return (
    <section id={`section-${id}`} className="scroll-mt-20 space-y-4">
      {children}
    </section>
  );
}
