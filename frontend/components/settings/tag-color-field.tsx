// @ts-nocheck
import { useRef } from "react";
import { HiOutlinePencil } from "react-icons/hi2";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export const TAG_COLORS = [
  { name: "Red", value: "#EF4444" },
  { name: "Orange", value: "#F97316" },
  { name: "Amber", value: "#F59E0B" },
  { name: "Green", value: "#10B981" },
  { name: "Teal", value: "#14B8A6" },
  { name: "Cyan", value: "#06B6D4" },
  { name: "Blue", value: "#3B82F6" },
  { name: "Indigo", value: "#6366F1" },
  { name: "Violet", value: "#8B5CF6" },
  { name: "Pink", value: "#EC4899" },
];

function isValidHex(value: string) {
  return /^#[0-9A-Fa-f]{6}$/.test(value);
}

interface TagColorFieldProps {
  value: string;
  onChange: (color: string) => void;
  label?: string;
  id?: string;
  labelClassName?: string;
}

export default function TagColorField({
  value,
  onChange,
  label = "Color",
  id = "tag-color",
  labelClassName,
}: TagColorFieldProps) {
  const colorInputRef = useRef<HTMLInputElement>(null);
  const displayColor = isValidHex(value) ? value : TAG_COLORS[0].value;
  const isPreset = TAG_COLORS.some(
    (c) => c.value.toUpperCase() === displayColor.toUpperCase(),
  );

  return (
    <div className="space-y-3">
      <Label htmlFor={id} className={labelClassName}>
        {label}
      </Label>

      <div>
        <button
          type="button"
          onClick={() => colorInputRef.current?.click()}
          className={cn(
            "inline-flex items-center gap-2 rounded-full border bg-white px-1.5 py-1 transition-colors hover:border-gray-300 hover:bg-gray-50",
            !isPreset
              ? "border-gray-900 ring-2 ring-gray-200 ring-offset-1"
              : "border-gray-200",
          )}
          aria-label="Pick custom color"
        >
          <span
            className="h-6 w-6 shrink-0 rounded-full border border-gray-200/80"
            style={{ backgroundColor: displayColor }}
          />
          <HiOutlinePencil className="h-4 w-4 text-gray-700" />
        </button>
        <input
          ref={colorInputRef}
          id={id}
          type="color"
          value={displayColor}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="sr-only"
          tabIndex={-1}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TAG_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-label={c.name}
            className={cn(
              "h-7 w-7 rounded-full border-2 transition-all",
              displayColor.toUpperCase() === c.value.toUpperCase()
                ? "border-gray-900 ring-2 ring-gray-200 ring-offset-1"
                : "border-transparent hover:scale-105",
            )}
            style={{ backgroundColor: c.value }}
            onClick={() => onChange(c.value)}
          />
        ))}
      </div>
    </div>
  );
}
