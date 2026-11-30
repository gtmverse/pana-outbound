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
  PHONE_DIAL_CODES,
  getDialOptionByIso,
  type DialOption,
} from "@/lib/phoneDialCodes";

function CountryFlag({
  iso2,
  className,
}: {
  iso2: string;
  className?: string;
}) {
  const code = iso2.toLowerCase();
  return (
    <img
      src={`https://flagcdn.com/w40/${code}.png`}
      srcSet={`https://flagcdn.com/w80/${code}.png 2x`}
      alt=""
      className={cn(
        "h-4 w-[22px] shrink-0 rounded-[2px] object-cover",
        className,
      )}
    />
  );
}

type PhoneCountryCodeSelectProps = {
  value: string;
  onValueChange: (iso2: string) => void;
  disabled?: boolean;
  triggerClassName?: string;
  chevronClassName?: string;
  extraOptions?: DialOption[];
};

function matchesCountrySearch(option: DialOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const dialDigits = option.code.replace("+", "");
  const qDigits = q.replace(/\D/g, "");

  return (
    option.country.toLowerCase().includes(q) ||
    option.iso2.toLowerCase().includes(q) ||
    option.code.toLowerCase().includes(q) ||
    (qDigits.length > 0 && dialDigits.includes(qDigits))
  );
}

export function PhoneCountryCodeSelect({
  value,
  onValueChange,
  disabled,
  triggerClassName,
  chevronClassName,
  extraOptions = [],
}: PhoneCountryCodeSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const options = useMemo(
    () => [...extraOptions, ...PHONE_DIAL_CODES],
    [extraOptions],
  );

  const selected =
    getDialOptionByIso(value) ?? extraOptions[0] ?? PHONE_DIAL_CODES[0];

  const filteredOptions = useMemo(() => {
    if (!search.trim()) return options;
    return options.filter((option) => matchesCountrySearch(option, search));
  }, [options, search]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      return;
    }
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const handleSelect = (iso2: string) => {
    onValueChange(iso2);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={
            selected
              ? `${selected.country} ${selected.code}`
              : "Country code"
          }
          className={cn(
            "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            triggerClassName,
          )}
        >
          {selected ? (
            <span className="flex min-w-0 items-center gap-2 truncate">
              <CountryFlag iso2={selected.iso2} />
              <span>{selected.code}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">Country code</span>
          )}
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 opacity-50", chevronClassName)}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="flex w-[min(320px,calc(100vw-2rem))] flex-col p-0"
        style={{ maxHeight: "min(360px, calc(100dvh - 120px))" }}
        align="start"
      >
        <div className="shrink-0 border-b p-2">
          <Input
            ref={searchInputRef}
            placeholder="Search country or code..."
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
              No countries found
            </div>
          ) : (
            <div className="p-1">
              {filteredOptions.map((option) => {
                const isSelected = option.iso2 === value;
                return (
                  <button
                    key={option.iso2}
                    type="button"
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted",
                      isSelected && "bg-muted/70",
                    )}
                    onClick={() => handleSelect(option.iso2)}
                  >
                    <CountryFlag iso2={option.iso2} />
                    <span className="min-w-0 flex-1 truncate">
                      {option.country}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {option.code}
                    </span>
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
