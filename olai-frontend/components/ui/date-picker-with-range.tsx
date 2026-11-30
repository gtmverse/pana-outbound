"use client";

import * as React from "react";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";
import type { DateRange } from "react-day-picker";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface DatePickerWithRangeProps {
  value?: DateRange;
  onChange?: (range: DateRange | undefined) => void;
  placeholder?: string;
  numberOfMonths?: number;
  id?: string;
  className?: string;
  triggerClassName?: string;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultMonth?: Date;
  showIcon?: boolean;
  variant?: "default" | "form";
  hasError?: boolean;
  /** Set false when used inside dialogs/sheets so the calendar popover is not trapped. */
  popoverModal?: boolean;
}

export function DatePickerWithRange({
  value,
  onChange,
  placeholder = "Pick a date",
  numberOfMonths = 2,
  id,
  className,
  triggerClassName,
  disabled,
  open,
  onOpenChange,
  defaultMonth,
  showIcon = true,
  variant = "default",
  hasError = false,
  popoverModal = true,
}: DatePickerWithRangeProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange} modal={popoverModal}>
      <PopoverTrigger asChild>
        {variant === "form" ? (
          <button
            id={id}
            type="button"
            disabled={disabled}
            className={cn(
              "flex h-9 w-full items-center justify-start gap-2 rounded-md border bg-white px-3 text-left text-sm font-normal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-0",
              hasError
                ? "border-red-300 focus-visible:border-red-300 focus-visible:ring-red-100"
                : "border-gray-200 focus-visible:border-gray-300 focus-visible:ring-gray-100",
              !value?.from && "text-gray-400",
              value?.from && "text-gray-900",
              triggerClassName,
              className,
            )}
          >
            <CalendarIcon className="h-4 w-4 shrink-0 text-gray-400" />
            {value?.from ? (
              value.to ? (
                <>
                  {format(value.from, "dd/MM/yyyy")} -{" "}
                  {format(value.to, "dd/MM/yyyy")}
                </>
              ) : (
                format(value.from, "dd/MM/yyyy")
              )
            ) : (
              <span>{placeholder}</span>
            )}
          </button>
        ) : (
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn(
            "justify-start px-2.5 text-left font-normal",
            !value?.from && "text-muted-foreground",
            triggerClassName,
            className,
          )}
        >
          <CalendarIcon className={cn("h-4 w-4", showIcon ? "mr-2" : "hidden")} />
          {value?.from ? (
            value.to ? (
              <>
                {format(value.from, "LLL dd, y")} -{" "}
                {format(value.to, "LLL dd, y")}
              </>
            ) : (
              format(value.from, "LLL dd, y")
            )
          ) : (
            <span>{placeholder}</span>
          )}
        </Button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          defaultMonth={defaultMonth ?? value?.from}
          selected={value}
          onSelect={onChange}
          numberOfMonths={numberOfMonths}
        />
      </PopoverContent>
    </Popover>
  );
}
