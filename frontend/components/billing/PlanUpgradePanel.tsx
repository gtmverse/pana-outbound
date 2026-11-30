import Link from "next/link";
import { Button } from "@/components/ui/button";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";

type PlanUpgradePanelProps = {
  workspaceId: string;
  title?: string;
  description?: string;
  ctaLabel?: string;
  className?: string;
};

/**
 * Full-page / section upgrade prompt for plan-gated surfaces.
 */
export function PlanUpgradePanel({
  workspaceId,
  title = "Upgrade your plan",
  description = "This feature is not included in your current plan.",
  ctaLabel = "View plans",
  className,
}: PlanUpgradePanelProps) {
  return (
    <div
      className={cn(
        "mx-auto max-w-lg space-y-4 py-16 text-center",
        className,
      )}
    >
      <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
      <p className="text-sm text-muted-foreground">{description}</p>
      <Button asChild>
        <Link href={workspacePath(workspaceId, "/settings/plans")}>
          {ctaLabel}
        </Link>
      </Button>
    </div>
  );
}

type PlanQuotaBannerProps = {
  workspaceId: string;
  message: string;
  className?: string;
  showUpgrade?: boolean;
};

/**
 * Inline banner when a quota is exhausted (soft lock; CTA to plans).
 */
export function PlanQuotaBanner({
  workspaceId,
  message,
  className,
  showUpgrade = true,
}: PlanQuotaBannerProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <p>{message}</p>
      {showUpgrade ? (
        <Button
          asChild
          type="button"
          variant="outline"
          size="sm"
          className="h-8 shrink-0 border-amber-200 bg-white text-amber-950 hover:bg-amber-50"
        >
          <Link href={workspacePath(workspaceId, "/settings/plans")}>
            Upgrade
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
