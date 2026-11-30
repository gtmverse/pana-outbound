"use client";

import * as React from "react";
import { Clock } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  filterTimeSlotOptions,
  findNearestSlotIndex,
  formatTime12Hour,
  generateTimeSlotOptions,
  parseFlexibleTimeInput,
  type TimeSuggestionInterval,
} from "@/lib/timePickerUtils";

interface TimePickerProps
  extends Omit<
    React.ComponentProps<typeof Input>,
    "type" | "value" | "onChange" | "defaultValue"
  > {
  value?: string;
  onChange?: (value: string) => void;
  variant?: "default" | "form";
  hasError?: boolean;
  /** When set, shows a scrollable popover of preset times at this interval. */
  suggestionInterval?: TimeSuggestionInterval;
}

function timePickerInputClass({
  variant,
  hasError,
  className,
}: {
  variant: "default" | "form";
  hasError: boolean;
  className?: string;
}) {
  return cn(
    variant === "form" &&
      cn(
        "h-9 w-full rounded-md border bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2",
        hasError
          ? "border-red-300 focus:border-red-300 focus:ring-red-100"
          : "border-gray-200 focus:border-gray-300 focus:ring-gray-100",
      ),
    className,
  );
}

function BasicTimePicker({
  value = "",
  onChange,
  className,
  variant = "default",
  hasError = false,
  step = 60,
  id,
  ...props
}: TimePickerProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);

  const openPicker = () => {
    const input = inputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      input.showPicker();
      return;
    }
    input.click();
  };

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        id={id}
        type="time"
        value={value}
        step={step}
        onChange={(event) => onChange?.(event.target.value)}
        className={cn(
          "appearance-none bg-background pr-9 [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none",
          timePickerInputClass({ variant, hasError, className }),
          !value && "text-gray-400",
        )}
        {...props}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Open time picker"
        onClick={openPicker}
        className={cn(
          "absolute right-2 top-1/2 -translate-y-1/2 rounded-sm text-gray-400 transition-colors hover:text-gray-600",
          props.disabled && "pointer-events-none opacity-50",
        )}
      >
        <Clock className="h-4 w-4 shrink-0" />
      </button>
    </div>
  );
}

function TimePickerWithSuggestions({
  value = "",
  onChange,
  className,
  variant = "default",
  hasError = false,
  suggestionInterval = 15,
  disabled,
  id,
  placeholder = "Select time",
  ...props
}: TimePickerProps & { suggestionInterval: TimeSuggestionInterval }) {
  const slots = React.useMemo(
    () => generateTimeSlotOptions(suggestionInterval),
    [suggestionInterval],
  );
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [isEditing, setIsEditing] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const selectedRef = React.useRef<HTMLButtonElement>(null);
  const draftRef = React.useRef(draft);

  const displayValue = value ? formatTime12Hour(value) : "";
  const isQuerying =
    isEditing &&
    draft.trim() !== "" &&
    draft.trim().toLowerCase() !== displayValue.toLowerCase();
  const visibleSlots = React.useMemo(
    () => (isQuerying ? filterTimeSlotOptions(draft, slots) : slots),
    [draft, isQuerying, slots],
  );

  React.useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  React.useEffect(() => {
    if (!isEditing) {
      setDraft(displayValue);
    }
  }, [displayValue, isEditing]);

  React.useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      if (isQuerying) {
        listRef.current?.scrollTo({ top: 0 });
        return;
      }
      const index = value
        ? findNearestSlotIndex(value, slots)
        : findNearestSlotIndex("09:00", slots);
      const target =
        selectedRef.current ||
        listRef.current?.querySelectorAll("button")[index];
      target?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, slots, value, isQuerying, visibleSlots]);

  const commitDraft = React.useCallback(() => {
    const parsed = parseFlexibleTimeInput(draftRef.current);
    if (parsed) {
      onChange?.(parsed);
      setDraft(formatTime12Hour(parsed));
    } else if (value) {
      setDraft(formatTime12Hour(value));
    } else {
      setDraft("");
    }
    setIsEditing(false);
  }, [onChange, value]);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        setOpen(true);
        return;
      }
      commitDraft();
      setOpen(false);
    },
    [commitDraft],
  );

  const handleSelect = (nextValue: string) => {
    onChange?.(nextValue);
    setDraft(formatTime12Hour(nextValue));
    setIsEditing(false);
    setOpen(false);
  };

  const keepOpenForTarget = (target: EventTarget | null) =>
    target instanceof Node && inputRef.current?.contains(target);

  return (
    <Popover open={open} onOpenChange={handleOpenChange} modal={false}>
      <PopoverAnchor asChild>
        <Input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="text"
          autoComplete="off"
          disabled={disabled}
          placeholder={placeholder}
          value={isEditing ? draft : displayValue}
          onFocus={() => {
            if (disabled) return;
            setIsEditing(true);
            setDraft(displayValue);
            setOpen(true);
          }}
          onChange={(event) => {
            setIsEditing(true);
            setDraft(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (isQuerying && visibleSlots.length === 1) {
                handleSelect(visibleSlots[0].value);
                return;
              }
              commitDraft();
              setOpen(false);
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setDraft(displayValue);
              setIsEditing(false);
              setOpen(false);
            }
          }}
          className={timePickerInputClass({ variant, hasError, className })}
          {...props}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] overflow-hidden p-1"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (keepOpenForTarget(event.target)) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (keepOpenForTarget(event.target)) {
            event.preventDefault();
          }
        }}
        onWheel={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
      >
        <div
          ref={listRef}
          className="max-h-60 touch-pan-y overflow-y-auto overscroll-y-contain"
          style={{ WebkitOverflowScrolling: "touch" }}
          onWheelCapture={(event) => event.stopPropagation()}
          onWheel={(event) => event.stopPropagation()}
        >
          {visibleSlots.length === 0 ? (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">
              No matching times
            </div>
          ) : (
            visibleSlots.map((slot, index) => {
              const selected = slot.value === value;
              const nearest =
                !isQuerying &&
                !selected &&
                value &&
                index === findNearestSlotIndex(value, visibleSlots);
              return (
                <button
                  key={slot.value}
                  ref={selected || nearest ? selectedRef : undefined}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => handleSelect(slot.value)}
                  className={cn(
                    "flex w-full rounded-sm px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent",
                    selected && "bg-accent font-medium text-accent-foreground",
                    !selected && nearest && "bg-gray-50 text-gray-900",
                  )}
                >
                  {slot.label}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function TimePicker({
  suggestionInterval,
  ...props
}: TimePickerProps) {
  if (suggestionInterval) {
    return (
      <TimePickerWithSuggestions
        suggestionInterval={suggestionInterval}
        {...props}
      />
    );
  }
  return <BasicTimePicker {...props} />;
}
