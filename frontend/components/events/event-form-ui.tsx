import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { IconType } from "react-icons";
import { FormShellBackButton } from "@/components/forms/form-shell-back-button";
import {
  HiOutlineAdjustmentsHorizontal,
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineDocumentText,
  HiOutlineEnvelope,
  HiOutlineFunnel,
  HiOutlineGlobeAlt,
  HiOutlineInformationCircle,
  HiOutlineQueueList,
  HiOutlineUserGroup,
} from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type EventFormStep = {
  id: number;
  label: string;
  icon: IconType;
};

export function getEventFormSteps(options?: {
  hasCustomFields?: boolean;
  isEditMode?: boolean;
  isOwnedEvent?: boolean;
}): EventFormStep[] {
  const {
    hasCustomFields = false,
    isEditMode = false,
    isOwnedEvent = false,
  } = options ?? {};
  const steps: (EventFormStep & { hidden?: boolean })[] = [
    { id: 0, label: "Basic details", icon: HiOutlineDocumentText },
    { id: 1, label: "Date & location", icon: HiOutlineCalendarDays },
    { id: 9, label: "Target ICP", icon: HiOutlineFunnel },
    { id: 2, label: "Goals", icon: HiOutlineChartBar },
    { id: 3, label: "Team", icon: HiOutlineUserGroup },
    {
      id: 4,
      label: "Additional info",
      icon: HiOutlineAdjustmentsHorizontal,
      hidden: !hasCustomFields,
    },
    {
      id: 5,
      label: "Landing page",
      icon: HiOutlineGlobeAlt,
      hidden: isEditMode,
    },
    {
      id: 7,
      label: "Agenda & speakers",
      icon: HiOutlineQueueList,
      hidden: !isOwnedEvent,
    },
    { id: 6, label: "Follow-up emails", icon: HiOutlineEnvelope },
  ];
  return steps.filter((step) => !step.hidden);
}

export function eventFormInputClass(hasError = false) {
  return cn(
    "h-9 w-full rounded-md border bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2",
    hasError
      ? "border-red-300 focus:border-red-300 focus:ring-red-100"
      : "border-gray-200 focus:border-gray-300 focus:ring-gray-100",
  );
}

export const EVENT_FORM_LABEL_CLASS =
  "mb-1.5 block text-xs font-medium text-gray-600";

export function eventFormSelectButtonClass(disabled = false) {
  return cn(
    "flex h-9 w-full items-center justify-between rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-900 transition-colors hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-100",
    disabled && "cursor-not-allowed bg-gray-50 opacity-60",
  );
}

export function EventFormHint({ content }: { content: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:text-gray-600"
          aria-label="More information"
        >
          <HiOutlineInformationCircle className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-xs leading-relaxed">
        {content}
      </TooltipContent>
    </Tooltip>
  );
}

export function EventFormLabel({
  htmlFor,
  children,
  hint,
  className,
}: {
  htmlFor?: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn("mb-1.5 flex items-center gap-1.5", className)}>
      <Label
        htmlFor={htmlFor}
        className="mb-0 text-xs font-medium text-gray-600"
      >
        {children}
      </Label>
      {hint ? <EventFormHint content={hint} /> : null}
    </div>
  );
}

export function EventFormSection({
  title,
  hint,
  headerAction,
  children,
  className,
}: {
  title: string;
  hint?: string;
  headerAction?: ReactNode;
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
      <div
        className={cn(
          "mb-4 border-b border-gray-100 pb-3",
          headerAction
            ? "flex items-center justify-between gap-3"
            : "flex items-center gap-1.5",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
          {hint ? <EventFormHint content={hint} /> : null}
        </div>
        {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

export function EventFormSubheading({ children }: { children: ReactNode }) {
  return (
    <p className="border-t border-gray-100 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
      {children}
    </p>
  );
}

export function scrollToEventFormSection(id: number) {
  const element = document.getElementById(`section-${id}`);
  const scrollContainer = document.getElementById("scroll-container");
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

const EVENT_FORM_ERROR_SECTION_MAP: Record<string, number> = {
  name: 0,
  company_participation: 8,
  start_date: 1,
  start_time: 1,
  end_date: 1,
  end_time: 1,
  organizer: 3,
};

/** Scroll the in-form panel to the first field with a validation error. */
export function scrollToFirstEventFormError(
  errors: Record<string, string>,
  options?: { hasCustomFields?: boolean },
) {
  const firstErrorField = Object.keys(errors)[0];
  if (!firstErrorField) return;

  let sectionId = EVENT_FORM_ERROR_SECTION_MAP[firstErrorField];
  if (sectionId == null && firstErrorField.startsWith("custom_")) {
    sectionId = options?.hasCustomFields ? 4 : 0;
  }
  if (sectionId != null) {
    scrollToEventFormSection(sectionId);
  }
}

export function EventFormSectionWrapper({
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

interface EventFormShellProps {
  title: string;
  backHref: string;
  onBack?: () => void;
  onCancel: () => void;
  submitLabel: string;
  loading?: boolean;
  submitDisabled?: boolean;
  onSubmit: () => void;
  ready?: boolean;
  hasCustomFields?: boolean;
  isEditMode?: boolean;
  isOwnedEvent?: boolean;
  children: ReactNode;
}

export function EventFormShell({
  title,
  backHref,
  onBack,
  onCancel,
  submitLabel,
  loading = false,
  submitDisabled = false,
  onSubmit,
  ready = true,
  hasCustomFields = false,
  isEditMode = false,
  isOwnedEvent = false,
  children,
}: EventFormShellProps) {
  const steps = useMemo(
    () => getEventFormSteps({ hasCustomFields, isEditMode, isOwnedEvent }),
    [hasCustomFields, isEditMode, isOwnedEvent],
  );
  const [currentStep, setCurrentStep] = useState(steps[0]?.id ?? 0);
  const pageInset = "px-5 sm:px-6 md:px-10";

  useEffect(() => {
    if (!ready) return;
    const scrollContainer = document.getElementById("scroll-container");
    if (!scrollContainer) return;

    const handleScroll = () => {
      const sections = steps
        .map((step) => document.getElementById(`section-${step.id}`))
        .filter(Boolean) as HTMLElement[];

      if (sections.length === 0) return;

      let activeSection = steps[0]?.id ?? 0;
      let maxVisibility = 0;
      const containerRect = scrollContainer.getBoundingClientRect();

      sections.forEach((section) => {
        const rect = section.getBoundingClientRect();
        const visibleTop = Math.max(rect.top, containerRect.top);
        const visibleBottom = Math.min(rect.bottom, containerRect.bottom);
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);

        if (visibleHeight > maxVisibility) {
          maxVisibility = visibleHeight;
          const idMatch = section.id.match(/section-(\d+)/);
          if (idMatch) activeSection = parseInt(idMatch[1], 10);
        }
      });

      const maxScroll =
        scrollContainer.scrollHeight - scrollContainer.clientHeight;
      const lastStepId = steps[steps.length - 1]?.id;
      if (scrollContainer.scrollTop >= maxScroll - 20 && lastStepId != null) {
        activeSection = lastStepId;
      }

      setCurrentStep(activeSection);
    };

    scrollContainer.addEventListener("scroll", handleScroll);
    handleScroll();
    return () => scrollContainer.removeEventListener("scroll", handleScroll);
  }, [ready, steps]);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-full min-h-0 flex-col">
        <header className="relative z-40 shrink-0 border-b border-[#e5e7eb] bg-white">
          <div
            className={cn(
              pageInset,
              "flex h-[55px] items-center justify-between gap-4",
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
            const Icon = step.icon;
            const isActive = currentStep === step.id;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => scrollToEventFormSection(step.id)}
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
                const Icon = step.icon;
                const isActive = currentStep === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => scrollToEventFormSection(step.id)}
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
            <form
              id="event-form"
              noValidate
              className="mx-auto max-w-2xl space-y-6"
            >
              {children}
            </form>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
