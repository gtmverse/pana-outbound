import { cn } from "@/lib/utils";

/** Matches bulk-select checkboxes in leads/expenses tables (workspace primary when checked). */
export const LEAD_TABLE_CHECKBOX_CLASS =
  "h-4 w-4 rounded border-gray-300 shadow-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-0 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground";

/** Opaque tint for selected rows — avoids scroll bleed-through on sticky cells. */
export const LEAD_TABLE_SELECTED_ROW_BG =
  "bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)]";

/** Sticky end actions column width + matching status sticky offset. */
export function leadTableActionsColumnLayout({
  canEdit = false,
  canDelete = false,
  showPushMenu = false,
}: {
  canEdit?: boolean;
  canDelete?: boolean;
  showPushMenu?: boolean;
}) {
  const count =
    (canEdit ? 1 : 0) + (showPushMenu ? 1 : 0) + (canDelete ? 1 : 0);
  if (count >= 3) {
    return {
      widthClass: "w-[6.75rem]",
      statusRightClass: "right-[6.75rem]",
    };
  }
  if (count === 2) {
    return {
      widthClass: "w-[4.75rem]",
      statusRightClass: "right-[4.75rem]",
    };
  }
  if (count === 1) {
    return { widthClass: "w-10", statusRightClass: "right-10" };
  }
  return { widthClass: "w-10", statusRightClass: "right-0" };
}

export function leadTableStickyCellClass(
  isSelected: boolean,
  edge: "left" | "right" | "status",
  showRowActions = false,
  statusRightClass = "right-10",
) {
  return cn(
    "sticky",
    edge === "left" && "left-0 z-10",
    edge === "right" && "right-0 z-30",
    edge === "status" &&
      cn(
        "z-20 overflow-hidden",
        showRowActions ? statusRightClass : "right-0",
      ),
    isSelected
      ? cn(LEAD_TABLE_SELECTED_ROW_BG, "group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)]")
      : "bg-white group-hover:bg-gray-50",
  );
}
