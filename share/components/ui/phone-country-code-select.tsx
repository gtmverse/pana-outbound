"use client";

/**
 * Country dial-code picker for the public form renderer.
 *
 * Deliberately self-contained: the share app has no Radix or shadcn primitives,
 * so this reimplements the popover the main app gets from `@/components/ui/popover`.
 * The props and the trigger markup mirror
 * `frontend/components/ui/phone-country-code-select.tsx` so both renderers of the
 * same form look and behave alike.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  PHONE_DIAL_CODES,
  getDialOptionByIso,
  isoToFlag,
  type DialOption,
} from "@/lib/phoneDialCodes";

type PhoneCountryCodeSelectProps = {
  value: string;
  onValueChange: (iso2: string) => void;
  disabled?: boolean;
  triggerClassName?: string;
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
  extraOptions = [],
}: PhoneCountryCodeSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // The trigger sits inside an `overflow-hidden` wrapper, so the panel is
  // fixed-positioned off the trigger's rect rather than absolutely positioned —
  // otherwise the dropdown is clipped by that wrapper.
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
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

  const position = () => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setRect({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 280) });
  };

  useLayoutEffect(() => {
    if (!open) return;
    position();
  }, [open]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      return;
    }
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);

    const onDocPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    // Reposition rather than close: the form scrolls on mobile while the
    // picker is open.
    const onReflow = () => position();

    document.addEventListener("mousedown", onDocPointerDown);
    document.addEventListener("touchstart", onDocPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onReflow, true);
    window.addEventListener("resize", onReflow);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", onDocPointerDown);
      document.removeEventListener("touchstart", onDocPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onReflow, true);
      window.removeEventListener("resize", onReflow);
    };
  }, [open]);

  const handleSelect = (iso2: string) => {
    onValueChange(iso2);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-10 w-full items-center justify-between bg-transparent px-3 py-2 text-sm text-gray-800 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
          triggerClassName,
        )}
      >
        {selected ? (
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <span className="text-base leading-none" aria-hidden>
              {isoToFlag(selected.iso2)}
            </span>
            <span>{selected.code}</span>
          </span>
        ) : (
          <span className="text-gray-400">Country code</span>
        )}
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>

      {open && rect && (
        <div
          ref={panelRef}
          role="listbox"
          className="fixed z-50 flex flex-col overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg"
          style={{
            top: rect.top,
            left: rect.left,
            width: `min(${rect.width}px, calc(100vw - 2rem))`,
            maxHeight: "min(360px, calc(100dvh - 120px))",
          }}
        >
          <div className="shrink-0 border-b border-gray-200 p-2">
            <input
              ref={searchInputRef}
              placeholder="Search country or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 w-full rounded-md border border-gray-200 px-2 text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            {filteredOptions.length === 0 && (
              <p className="px-3 py-2 text-sm text-gray-500">No country found.</p>
            )}
            {filteredOptions.map((option) => (
              <button
                key={`${option.iso2}-${option.code}`}
                type="button"
                role="option"
                aria-selected={option.iso2 === selected?.iso2}
                onClick={() => handleSelect(option.iso2)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-50"
              >
                <span className="text-base leading-none" aria-hidden>
                  {isoToFlag(option.iso2)}
                </span>
                <span className="min-w-0 flex-1 truncate">{option.country}</span>
                <span className="shrink-0 text-gray-500">{option.code}</span>
                {option.iso2 === selected?.iso2 && (
                  <Check className="h-4 w-4 shrink-0 text-gray-700" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
