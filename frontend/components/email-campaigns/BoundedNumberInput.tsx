import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Whole-number input that lets people clear it and type freely. Values outside
 * min–max are flagged while typing and only corrected (with a message) when
 * the field is left, instead of snapping on every keystroke.
 */
export function BoundedNumberInput({
  value,
  min,
  max,
  label,
  onLiveChange,
  onCommit,
  disabled,
  placeholder,
  className,
}: {
  value: number | string | null | undefined;
  min: number;
  max: number;
  /** Used in messages, e.g. "Daily limit". */
  label: string;
  /** Valid values while typing (e.g. to update shares). */
  onLiveChange?: (n: number) => void;
  /** Final value when the field is left or Enter is pressed. */
  onCommit: (n: number) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const shown = value === null || value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(shown);
  }, [shown, editing]);

  const n = draft === "" ? null : Number(draft);
  const tooHigh = n !== null && n > max;
  const tooLow = n !== null && n < min;

  const commit = () => {
    setEditing(false);
    if (n === null || !Number.isFinite(n)) {
      setDraft(shown);
      return;
    }
    let next = n;
    if (n > max) {
      next = max;
      toast.error(`${label} can be at most ${max}. Set to ${max}.`);
    } else if (n < min) {
      next = min;
      toast.error(`${label} must be at least ${min}. Set to ${min}.`);
    }
    setDraft(String(next));
    onCommit(next);
  };

  return (
    <div className="min-w-0">
      <Input
        type="text"
        inputMode="numeric"
        className={cn(
          "h-8",
          (tooHigh || tooLow) && "border-red-400 focus-visible:ring-red-300",
          className,
        )}
        disabled={disabled}
        placeholder={placeholder}
        value={disabled && !shown ? "" : draft}
        title={`${label}: ${min} to ${max}`}
        aria-invalid={tooHigh || tooLow}
        onFocus={() => setEditing(true)}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
          setEditing(true);
          setDraft(digits);
          const v = digits === "" ? null : Number(digits);
          if (v !== null && v >= min && v <= max) onLiveChange?.(v);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(shown);
            setEditing(false);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {tooHigh || tooLow ? (
        <p className="mt-0.5 text-[10px] font-medium leading-4 text-red-600">
          {tooHigh ? `Max ${max}` : `Min ${min}`}
        </p>
      ) : null}
    </div>
  );
}
