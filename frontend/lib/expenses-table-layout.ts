import { cn } from "@/lib/utils";

export const EXPENSE_TABLE_SELECTED_ROW_BG =
  "bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]";

export const EXPENSE_TABLE_CHECKBOX_CLASS =
  "h-4 w-4 rounded border-gray-300 shadow-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-0 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground";

export const EXPENSE_SORT_HEADER_BUTTON =
  "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export const EXPENSE_SORT_HEADER_BUTTON_RIGHT =
  "inline-flex w-full items-center justify-end rounded-md px-1 py-0.5 -mr-1 ml-auto hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

/** Edge shadow so columns scrolling under the sticky actions column read as covered, not clipped. */
const STICKY_RIGHT_EDGE_SHADOW =
  "shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)] dark:shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.7)]";

export function expenseTableStickyCellClass(
  isSelected: boolean,
  edge: "left" | "right" | "status",
  showRowActions = false,
) {
  return cn(
    "sticky",
    edge === "left" && "left-0 z-10",
    edge === "right" && cn("right-0 z-30", STICKY_RIGHT_EDGE_SHADOW),
    edge === "status" &&
      cn("z-20 overflow-hidden", showRowActions ? "right-[5.5rem]" : "right-0"),
    isSelected
      ? cn(
          EXPENSE_TABLE_SELECTED_ROW_BG,
          "group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]",
        )
      : "bg-white group-hover:bg-gray-50 dark:group-hover:bg-muted",
  );
}

export function expenseTableStickyHeadClass(
  edge: "status" | "right",
  showRowActions = false,
) {
  return cn(
    "sticky bg-gray-50",
    edge === "status" &&
      cn("z-20", showRowActions ? "right-[5.5rem]" : "right-0"),
    edge === "right" && cn("right-0 z-30", STICKY_RIGHT_EDGE_SHADOW),
  );
}
