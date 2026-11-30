"use client";

import * as React from "react";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function parsePickerDate(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const trimmed = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const date = new Date(`${trimmed}T12:00:00`);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  try {
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? undefined : date;
  } catch {
    return undefined;
  }
}

export function formatPickerDate(date?: Date): string {
  if (!date) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface DatePickerProps {
  value?: string | null;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  fromDate?: Date;
  toDate?: Date;
  defaultMonth?: Date;
  /** Form field styling (matches event create inputs) instead of outline button */
  variant?: "default" | "form";
  hasError?: boolean;
  id?: string;
  /** Set false when used inside dialogs/sheets so the calendar popover is not trapped. */
  popoverModal?: boolean;
}

export function DatePicker({
  value,
  onChange,
  placeholder = "Pick a date",
  disabled = false,
  className,
  fromDate,
  toDate,
  defaultMonth,
  variant = "default",
  hasError = false,
  id,
  popoverModal = true,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selected = parsePickerDate(value);

  const disabledMatchers = [
    ...(fromDate ? [{ before: fromDate }] : []),
    ...(toDate ? [{ after: toDate }] : []),
  ];

  return (
    <Popover open={open} onOpenChange={setOpen} modal={popoverModal}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          className={cn(
            variant === "form"
              ? cn(
                  "flex h-9 w-full items-center justify-start gap-2 rounded-md border bg-white px-3 text-left text-sm font-normal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-0",
                  hasError
                    ? "border-red-300 focus-visible:border-red-300 focus-visible:ring-red-100"
                    : "border-gray-200 focus-visible:border-gray-300 focus-visible:ring-gray-100",
                  !selected && "text-gray-400",
                  selected && "text-gray-900",
                )
              : cn(
                  buttonVariants({ variant: "outline" }),
                  "h-9 w-full justify-start gap-2 px-2.5 text-left font-normal",
                  !selected && "text-muted-foreground",
                ),
            className,
          )}
        >
          <CalendarIcon
            className={cn(
              "h-4 w-4 shrink-0",
              variant === "form" ? "text-gray-400" : "opacity-60",
            )}
          />
          {selected ? format(selected, "dd/MM/yyyy") : placeholder}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected ?? defaultMonth}
          onSelect={(date) => {
            onChange(formatPickerDate(date));
            setOpen(false);
          }}
          disabled={disabledMatchers.length > 0 ? disabledMatchers : undefined}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
