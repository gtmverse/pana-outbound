import { cn } from "@/lib/utils";

const STICKY_SELECT_WIDTH = "w-11 min-w-[2.75rem] max-w-[2.75rem]";

export function stickySelectHeaderClass() {
  return cn("sticky left-0 z-20 bg-gray-50 px-3", STICKY_SELECT_WIDTH);
}

export function stickyNameHeaderClass() {
  return cn(
    "sticky left-11 z-20 min-w-[9rem] bg-gray-50",
    "border-r border-gray-200 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.06)] dark:border-border",
  );
}

export function stickySelectCellClass(isSelected: boolean) {
  return cn(
    "sticky left-0 z-10 px-3 align-middle",
    STICKY_SELECT_WIDTH,
    isSelected
      ? "bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))] dark:group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]"
      : "bg-white group-hover:bg-gray-50 dark:group-hover:bg-muted",
  );
}

export function stickyNameCellClass(isSelected: boolean) {
  return cn(
    "sticky left-11 z-10 min-w-[9rem] max-w-[14rem] font-medium",
    "border-r border-gray-200 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.06)] dark:border-border",
    isSelected
      ? "bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))] dark:group-hover:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]"
      : "bg-white group-hover:bg-gray-50 dark:group-hover:bg-muted",
  );
}
