import { ArrowDownWideNarrow, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getSortLabel, type SortOption } from "@/lib/list-ordering";
import { cn } from "@/lib/utils";

type SortDropdownVariant = "toolbar" | "outline" | "ghost";

interface SortDropdownProps {
  ordering: string;
  options: readonly SortOption[];
  onOrderingChange: (ordering: string) => void;
  fallbackLabel?: string;
  align?: "start" | "center" | "end";
  menuClassName?: string;
  variant?: SortDropdownVariant;
  className?: string;
  triggerClassName?: string;
  disabled?: boolean;
}

const TOOLBAR_TRIGGER_CLASS =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 shadow-none transition-colors hover:bg-gray-50 disabled:opacity-50";

export function SortDropdown({
  ordering,
  options,
  onOrderingChange,
  fallbackLabel = "Sort",
  align = "end",
  menuClassName = "w-52",
  variant = "toolbar",
  className,
  triggerClassName,
  disabled = false,
}: SortDropdownProps) {
  const label = getSortLabel(ordering, options, fallbackLabel);

  const triggerContent = (
    <>
      <ArrowDownWideNarrow className="h-4 w-4 shrink-0" />
      <span className="max-w-[10rem] truncate sm:max-w-[12rem]">{label}</span>
      <ChevronDown className="h-4 w-4 opacity-50" />
    </>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {variant === "toolbar" ? (
          <button
            type="button"
            className={cn(TOOLBAR_TRIGGER_CLASS, className, triggerClassName)}
          >
            {triggerContent}
          </button>
        ) : (
          <Button
            type="button"
            variant={variant === "outline" ? "outline" : "ghost"}
            className={cn(
              variant === "outline"
                ? "h-9 gap-2 rounded-lg border-[#e5e7eb]"
                : "h-9 gap-2 rounded-lg px-3 font-medium text-gray-600 hover:bg-gray-100/80 hover:text-gray-900",
              className,
              triggerClassName,
            )}
          >
            {triggerContent}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className={cn(menuClassName, "max-h-72 overflow-y-auto p-1")}
      >
        {options.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onSelect={() => onOrderingChange(option.value)}
            className={cn(
              ordering === option.value && "bg-primary/10 font-medium text-primary",
            )}
          >
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
