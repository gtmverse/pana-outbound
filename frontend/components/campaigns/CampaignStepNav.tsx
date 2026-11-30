import { Fragment, type ComponentType } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

export type CampaignStep = {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  count?: number;
  /** Why the step can't be opened yet; shown as a tooltip and disables it. */
  lockedReason?: string;
};

/**
 * lemlist-style campaign stepper: "Sequence › Leads › Launch › Performance".
 * `extras` (e.g. Settings) sit after the flow, without chevrons.
 */
export function CampaignStepNav({
  steps,
  extras = [],
  active,
  onChange,
}: {
  steps: CampaignStep[];
  extras?: CampaignStep[];
  active: string;
  onChange: (id: string) => void;
}) {
  const item = (step: CampaignStep) => {
    const Icon = step.icon;
    const isActive = step.id === active;
    return (
      <button
        key={step.id}
        type="button"
        onClick={() => onChange(step.id)}
        disabled={Boolean(step.lockedReason)}
        title={step.lockedReason}
        className={cn(
          "relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-[13px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
          isActive
            ? "text-foreground after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-orange-500"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <Icon className={cn("h-4 w-4", isActive ? "text-orange-500" : "")} />
        {step.label}
        {typeof step.count === "number" && (
          <span className="rounded-md bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">{step.count}</span>
        )}
      </button>
    );
  };

  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b border-border bg-background px-4 sm:px-6">
      {steps.map((step, i) => (
        <Fragment key={step.id}>
          {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />}
          {item(step)}
        </Fragment>
      ))}
      {extras.length > 0 && (
        <>
          <div className="mx-2 h-5 w-px shrink-0 bg-border" />
          {extras.map(item)}
        </>
      )}
    </div>
  );
}
