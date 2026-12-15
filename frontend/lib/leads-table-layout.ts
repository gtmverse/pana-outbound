import { cn } from "@/lib/utils";

/** Matches bulk-select checkboxes in leads/expenses tables (workspace primary when checked). */
export const LEAD_TABLE_CHECKBOX_CLASS =
  "h-4 w-4 rounded border-gray-300 shadow-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-0 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground";

/** Opaque tint for selected rows — avoids scroll bleed-through on sticky cells. */
export const LEAD_TABLE_SELECTED_ROW_BG =
  "bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]";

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

/** Left offset for the pinned Name column (sits right of the w-10 checkbox column when present). */
export function leadTableNameStickyLeftClass(hasCheckboxColumn: boolean) {
  return hasCheckboxColumn ? "left-10" : "left-0";
}

/** Divider on the pinned Name column's right edge; inset shadow stays put while the table scrolls. */
export const LEAD_TABLE_NAME_STICKY_DIVIDER =
  "shadow-[inset_-1px_0_0_hsl(var(--border))]";

export function leadTableStickyCellClass(
  isSelected: boolean,
  edge: "left" | "right" | "status" | "name",
  showRowActions = false,
  statusRightClass = "right-10",
  nameLeftClass = "left-0",
) {
  return cn(
    // Status scrolls with the row: pinning it on the right made it slide over
    // the neighbouring columns (and over the pinned name) when scrolling sideways.
    edge !== "status" && "sticky",
    edge === "left" && "left-0 z-10",
    edge === "name" && cn(nameLeftClass, "z-10", LEAD_TABLE_NAME_STICKY_DIVIDER),
    edge === "right" && "right-0 z-30",
    edge === "status" && "overflow-hidden",
    isSelected
      ? cn(
          LEAD_TABLE_SELECTED_ROW_BG,
          "group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]",
        )
      : "bg-white group-hover:bg-gray-50 dark:group-hover:bg-muted",
  );
}
