import { useMemo, useRef, useState } from "react";
import { ChevronDown, Loader2, Search } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type EventRecordSelectOption = {
  value: string;
  label: string;
};

interface EventRecordSelectProps {
  value?: string | null;
  displayLabel?: string | null;
  options: EventRecordSelectOption[];
  canEdit?: boolean;
  isLoading?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
  disabledHint?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  onSave: (value: string | null) => Promise<void>;
}

export default function EventRecordSelect({
  value,
  displayLabel,
  options,
  canEdit = false,
  isLoading = false,
  emptyLabel = "Not set",
  disabled = false,
  disabledHint,
  searchable = true,
  searchPlaceholder = "Search events…",
  onSave,
}: EventRecordSelectProps) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value);
  const label = displayLabel || selected?.label || "";

  const filteredOptions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return options;
    return options.filter((option) =>
      option.label.toLowerCase().includes(query),
    );
  }, [options, searchQuery]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setSearchQuery("");
  };

  const content = (
    <span
      className={cn(
        "block truncate text-sm",
        label ? "text-gray-900" : "italic text-gray-400",
      )}
      title={label || emptyLabel}
    >
      {isLoading ? "Loading…" : label || emptyLabel}
    </span>
  );

  if (!canEdit || disabled) {
    if (disabled && disabledHint && !label) {
      return (
        <span className="block truncate text-sm italic text-gray-400">
          {disabledHint}
        </span>
      );
    }
    return content;
  }

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group/select flex w-full min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 text-left transition-colors hover:border-gray-200 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200"
          disabled={isLoading}
        >
          {content}
          {isLoading ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-gray-400" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/select:opacity-100" />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72 w-64 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (searchable) {
            searchInputRef.current?.focus();
          }
        }}
      >
        {searchable ? (
          <div
            className="sticky top-0 z-10 border-b border-gray-100 bg-white p-2"
            onPointerDown={(event) => event.preventDefault()}
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <Input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 border-gray-200 pl-8 text-sm shadow-none focus-visible:ring-1"
                onKeyDown={(event) => event.stopPropagation()}
              />
            </div>
          </div>
        ) : null}

        <div className="max-h-56 overflow-y-auto">
          <DropdownMenuItem
            className="cursor-pointer text-sm text-gray-500"
            onClick={() => {
              handleOpenChange(false);
              void onSave(null);
            }}
          >
            {emptyLabel}
          </DropdownMenuItem>
          {filteredOptions.map((option) => (
            <DropdownMenuItem
              key={option.value}
              className={cn(
                "cursor-pointer text-sm",
                value === option.value && "bg-gray-50 font-medium",
              )}
              onClick={() => {
                if (value !== option.value) {
                  handleOpenChange(false);
                  void onSave(option.value);
                }
              }}
            >
              {option.label}
            </DropdownMenuItem>
          ))}
          {!isLoading && options.length === 0 ? (
            <div className="px-2 py-3 text-xs text-gray-500">
              No options available
            </div>
          ) : null}
          {!isLoading && options.length > 0 && filteredOptions.length === 0 ? (
            <div className="px-2 py-3 text-xs text-gray-500">
              No events match your search
            </div>
          ) : null}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
