"use client";

import { useState, useEffect } from "react";
import { HexColorPicker, HexColorInput } from "react-colorful";
import { ChevronRight, PaintBucket } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function normalizeHex(h: string | undefined | null): string {
  if (!h || typeof h !== "string") return "";
  const s = h.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(s)) return s.toLowerCase();
  return "";
}

export type AccentPreset = { id: string; label: string; hex: string };

type AccentColorPickerProps = {
  value: string;
  onApply: (hex: string) => void;
  disabled?: boolean;
  presets: AccentPreset[];
  /** Extra swatches shown inside the “Swatches” panel (in addition to `presets`). */
  extraSwatches?: { hex: string; label?: string }[];
  /** Ring the trigger when the current color is custom (not one of the top preset chips). */
  highlightCustom?: boolean;
};

export function AccentColorPicker({
  value,
  onApply,
  disabled,
  presets,
  extraSwatches = [
    { hex: "#8b5cf6", label: "Violet" },
    { hex: "#0d9488", label: "Teal" },
    { hex: "#eab308", label: "Yellow" },
    { hex: "#64748b", label: "Slate" },
  ],
  highlightCustom = false,
}: AccentColorPickerProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => normalizeHex(value) || "#2563eb");
  const [swatchesOpen, setSwatchesOpen] = useState(false);

  const committedHex = normalizeHex(value) || "#2563eb";
  const safe = normalizeHex(draft) || committedHex;

  useEffect(() => {
    if (open) {
      setDraft(normalizeHex(value) || "#2563eb");
      setSwatchesOpen(false);
    }
  }, [open, value]);

  const handleApply = () => {
    const hex = normalizeHex(draft);
    if (hex) onApply(hex);
    setOpen(false);
  };

  const handleCancel = () => {
    setDraft(normalizeHex(value) || "#2563eb");
    setOpen(false);
  };

  const allSwatches = [
    ...presets.map((p) => ({ hex: p.hex, label: p.label })),
    ...extraSwatches,
  ];

  const customHighlight = highlightCustom && !open;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-12 w-12 items-center justify-center rounded-lg border-2 transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary",
            open
              ? "border-primary ring-2 ring-primary/30 ring-offset-1"
              : customHighlight
                ? "border-transparent ring-2 ring-offset-1"
                : "border-transparent bg-gradient-to-br from-sky-500 via-violet-500 to-orange-400 hover:opacity-95",
          )}
          style={
            customHighlight
              ? {
                  boxShadow: `0 0 0 2px ${committedHex}`,
                  background: `linear-gradient(135deg, ${committedHex}dd, ${committedHex})`,
                }
              : undefined
          }
          aria-label="Open custom color picker"
          aria-expanded={open}
        >
          <PaintBucket className="h-5 w-5 text-white drop-shadow" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        className="w-[min(100vw-2rem,20rem)] rounded-xl border border-gray-200/90 bg-white p-0 shadow-lg"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="p-3 pb-2">
          <HexColorPicker
            color={safe}
            onChange={(next) => setDraft(next)}
            className="w-full max-w-none rounded-lg [&_.react-colorful__saturation]:rounded-t-lg [&_.react-colorful__last-control]:rounded-b-lg"
            style={{ width: "100%", height: 200 }}
          />
        </div>

        <div className="border-t border-gray-100 px-3 py-2">
          <div className="flex items-center gap-2">
            <HexColorInput
              color={safe}
              prefixed
              onChange={(next) => setDraft(next)}
              className={cn(
                "min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 py-2 font-mono text-sm",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-0",
              )}
            />
            <div
              className="h-10 w-12 shrink-0 rounded-md border border-gray-200 shadow-inner"
              style={{ backgroundColor: safe }}
              aria-hidden
            />
          </div>
        </div>

        <Collapsible open={swatchesOpen} onOpenChange={setSwatchesOpen}>
          <CollapsibleTrigger
            type="button"
            className="flex w-full items-center justify-between border-t border-gray-100 px-3 py-2.5 text-left text-sm font-medium text-gray-700 hover:bg-gray-50/80"
          >
            <span className="flex items-center gap-2">
              <span
                className="h-4 w-4 rounded-full bg-gradient-to-r from-red-500 via-yellow-400 to-blue-600"
                aria-hidden
              />
              Swatches
            </span>
            <ChevronRight
              className={cn(
                "h-4 w-4 text-gray-400 transition-transform",
                swatchesOpen && "rotate-90",
              )}
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="grid grid-cols-4 gap-2 border-t border-gray-100 px-3 pb-3 pt-2">
              {allSwatches.map((s, idx) => (
                <button
                  key={`${s.hex}-${s.label ?? idx}`}
                  type="button"
                  title={s.label}
                  className={cn(
                    "h-9 w-full rounded-md border-2 shadow-sm transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-1",
                    normalizeHex(safe) === s.hex.toLowerCase()
                      ? "border-gray-900 ring-1 ring-gray-900"
                      : "border-transparent",
                  )}
                  style={{ backgroundColor: s.hex }}
                  onClick={() => setDraft(s.hex)}
                />
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>

        <div className="flex justify-end gap-2 border-t border-gray-100 px-3 py-3">
          <Button type="button" variant="outline" size="sm" onClick={handleCancel}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={handleApply}>
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
