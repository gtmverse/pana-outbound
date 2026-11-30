// @ts-nocheck
import { useState } from "react";
import { HexColorPicker, HexColorInput } from "react-colorful";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface ColorPickerProps {
  value: string;
  onChange: (v: string) => void;
  defaultColor?: string;
  onReset?: () => void;
  label?: string;
  /** Show a Transparent option in the picker (stores `"transparent"`). */
  allowTransparent?: boolean;
  /** Custom trigger; defaults to the hex field button. */
  trigger?: React.ReactNode;
}

const CHECKER = {
  backgroundImage:
    "linear-gradient(45deg, #e4e4e7 25%, transparent 25%), linear-gradient(-45deg, #e4e4e7 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e4e4e7 75%), linear-gradient(-45deg, transparent 75%, #e4e4e7 75%)",
  backgroundSize: "8px 8px",
  backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0",
};

export function ColorPicker({
  value,
  onChange,
  defaultColor = "#ffffff",
  onReset,
  label,
  allowTransparent = false,
  trigger,
}: ColorPickerProps) {
  const [open, setOpen] = useState(false);
  const isTransparent = allowTransparent && value === "transparent";
  const solidValue =
    value && value !== "transparent" ? value : defaultColor;
  const displayValue = isTransparent ? "transparent" : solidValue;

  const picker = (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {trigger || (
          <button
            type="button"
            className="flex h-9 w-full items-center gap-2.5 rounded-lg border border-gray-200 bg-white px-2.5 text-left transition-all hover:border-gray-300"
          >
            <span
              className="h-5 w-5 shrink-0 rounded-md border border-black/10 shadow-sm"
              style={
                isTransparent
                  ? CHECKER
                  : { backgroundColor: displayValue }
              }
            />
            <span className="flex-1 text-left text-[12px] font-mono text-gray-700">
              {isTransparent ? "Transparent" : String(displayValue).toUpperCase()}
            </span>
            <svg
              className="h-3.5 w-3.5 shrink-0 text-gray-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>
        )}
      </PopoverTrigger>
        <PopoverContent
          className="z-[9999] w-[240px] rounded-xl border border-gray-200 bg-white p-3 shadow-xl"
          align="start"
          side="bottom"
          sideOffset={6}
          collisionPadding={16}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {allowTransparent ? (
            <button
              type="button"
              onClick={() => {
                onChange("transparent");
                setOpen(false);
              }}
              className={cn(
                "mb-2.5 flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-left text-[12px] font-medium transition-colors",
                isTransparent
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-gray-200 bg-gray-50 text-gray-700 hover:border-gray-300 hover:bg-white",
              )}
            >
              <span
                className="h-5 w-5 shrink-0 rounded-md border border-black/10"
                style={CHECKER}
              />
              Transparent
            </button>
          ) : null}
          <HexColorPicker
            color={solidValue}
            onChange={(c) => onChange(c)}
            style={{ width: "100%", height: "160px" }}
          />
          <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2">
            <span className="font-mono text-[12px] text-gray-400">#</span>
            <HexColorInput
              color={solidValue}
              onChange={(c) => onChange(c)}
              prefixed={false}
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] uppercase text-gray-700 focus:outline-none"
            />
          </div>
        </PopoverContent>
      </Popover>
    );

  if (trigger) return picker;

  return (
    <div className="space-y-2">
      {(label || onReset) && (
        <div className="flex items-center justify-between">
          {label ? (
            <label className="text-[12px] font-medium text-gray-600">{label}</label>
          ) : (
            <span />
          )}
          {onReset && value ? (
            <button
              type="button"
              onClick={onReset}
              className="text-xs text-gray-500 hover:text-red-500 transition-colors"
            >
              Reset
            </button>
          ) : null}
        </div>
      )}
      {picker}
    </div>
  );
}
