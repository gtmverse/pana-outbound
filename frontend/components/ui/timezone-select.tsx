import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  TIMEZONE_OPTIONS,
  getTimezoneOptionOrFallback,
  matchesTimezoneSearch,
  type TimezoneOption,
} from "@/lib/timezoneOptions";

type TimezoneSelectProps = {
  value: string;
  onValueChange: (timezone: string) => void;
  disabled?: boolean;
  triggerClassName?: string;
  extraOptions?: TimezoneOption[];
};

export function TimezoneSelect({
  value,
  onValueChange,
  disabled,
  triggerClassName,
  extraOptions = [],
}: TimezoneSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const options = useMemo(() => {
    const extras = extraOptions.filter(
      (option) => !TIMEZONE_OPTIONS.some((item) => item.value === option.value),
    );
    return [...extras, ...TIMEZONE_OPTIONS];
  }, [extraOptions]);

  const selected = getTimezoneOptionOrFallback(value);

  const filteredOptions = useMemo(() => {
    if (!search.trim()) return options;
    return options.filter((option) => matchesTimezoneSearch(option, search));
  }, [options, search]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      return;
    }
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const handleSelect = (timezone: string) => {
    onValueChange(timezone);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            triggerClassName,
          )}
        >
          <span className="min-w-0 truncate text-left">
            {selected ? (
              <>
                <span className="text-muted-foreground">
                  {selected.offsetLabel}
                </span>{" "}
                <span>{selected.value}</span>
              </>
            ) : (
              <span className="text-muted-foreground">Select timezone</span>
            )}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="flex w-[min(420px,calc(100vw-2rem))] flex-col p-0"
        style={{ maxHeight: "min(360px, calc(100dvh - 120px))" }}
        align="start"
      >
        <div className="shrink-0 border-b p-2">
          <Input
            ref={searchInputRef}
            placeholder="Search timezone, country, or UTC offset..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
        </div>
        <div
          className="min-h-0 flex-1 overflow-y-auto"
          onWheel={(e) => e.stopPropagation()}
        >
          {filteredOptions.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              No timezones found
            </div>
          ) : (
            <div className="p-1">
              {filteredOptions.map((option) => {
                const isSelected = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted",
                      isSelected && "bg-muted/70",
                    )}
                    onClick={() => handleSelect(option.value)}
                  >
                    <span className="w-[78px] shrink-0 text-muted-foreground">
                      {option.offsetLabel}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{option.value}</span>
                    {option.countryName ? (
                      <span className="hidden max-w-[120px] shrink-0 truncate text-muted-foreground sm:inline">
                        {option.countryName}
                      </span>
                    ) : null}
                    {isSelected ? (
                      <Check className="h-4 w-4 shrink-0 text-primary" />
                    ) : (
                      <span className="h-4 w-4 shrink-0" aria-hidden />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
