"use client";

import { useMemo } from "react";
import type { DateRange } from "react-day-picker";
import { Label } from "@/components/ui/label";
import { DatePicker, formatPickerDate, parsePickerDate } from "@/components/ui/date-picker";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import { TimePicker } from "@/components/ui/time-picker";
import { DEFAULT_TIME_SUGGESTION_INTERVAL } from "@/lib/timePickerUtils";
import { cn } from "@/lib/utils";

type DemoDateTimeFieldsProps = {
  date: string;
  startTime: string;
  endTime: string;
  onDateChange: (value: string) => void;
  onStartTimeChange: (value: string) => void;
  onEndTimeChange: (value: string) => void;
  dateLabel?: string;
  startLabel?: string;
  endLabel?: string;
  showTimeRange?: boolean;
  useDateRange?: boolean;
  inModal?: boolean;
  dateId?: string;
  startTimeId?: string;
  endTimeId?: string;
  className?: string;
  labelClassName?: string;
  /** Popover suggestion interval in minutes (manual entry still allowed). */
  timeSuggestionInterval?: 15 | 30;
};

export function DemoDateTimeFields({
  date,
  startTime,
  endTime,
  onDateChange,
  onStartTimeChange,
  onEndTimeChange,
  dateLabel = "Date",
  startLabel = "Start",
  endLabel = "End",
  showTimeRange = true,
  useDateRange = false,
  inModal = true,
  dateId = "demo-date",
  startTimeId = "demo-start-time",
  endTimeId = "demo-end-time",
  className,
  labelClassName = "text-sm font-medium text-gray-900",
  timeSuggestionInterval = DEFAULT_TIME_SUGGESTION_INTERVAL,
}: DemoDateTimeFieldsProps) {
  const dateRange = useMemo<DateRange | undefined>(() => {
    if (!useDateRange || !date) return undefined;
    const [start, end] = date.split("|");
    const from = parsePickerDate(start);
    const to = parsePickerDate(end || start);
    if (!from && !to) return undefined;
    return { from, to };
  }, [date, useDateRange]);

  const handleDateRangeChange = (range: DateRange | undefined) => {
    const start = formatPickerDate(range?.from);
    const end = formatPickerDate(range?.to ?? range?.from);
    if (!start) {
      onDateChange("");
      return;
    }
    onDateChange(end && end !== start ? `${start}|${end}` : start);
  };

  return (
    <div className={cn("space-y-3", className)}>
      <div className="space-y-2">
        <Label htmlFor={dateId} className={labelClassName}>
          {dateLabel}
        </Label>
        {useDateRange ? (
          <DatePickerWithRange
            id={dateId}
            value={dateRange}
            onChange={handleDateRangeChange}
            placeholder="Select date range"
            numberOfMonths={2}
            variant="form"
            popoverModal={!inModal}
            triggerClassName="h-10 border-gray-200 bg-white"
          />
        ) : (
          <DatePicker
            id={dateId}
            value={date}
            onChange={onDateChange}
            placeholder="Select date"
            variant="form"
            popoverModal={!inModal}
            className="h-10 border-gray-200 bg-white"
          />
        )}
      </div>

      {showTimeRange ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor={startTimeId} className={labelClassName}>
              {startLabel}
            </Label>
            <TimePicker
              id={startTimeId}
              value={startTime}
              onChange={onStartTimeChange}
              variant="form"
              className="h-10 border-gray-200 bg-white"
              suggestionInterval={timeSuggestionInterval}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={endTimeId} className={labelClassName}>
              {endLabel}
            </Label>
            <TimePicker
              id={endTimeId}
              value={endTime}
              onChange={onEndTimeChange}
              variant="form"
              className="h-10 border-gray-200 bg-white"
              suggestionInterval={timeSuggestionInterval}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Parse stored demo date value (single day or `start|end` range) for API helpers. */
export function parseDemoDateValue(value: string): {
  startDate: string;
  endDate: string;
} {
  if (!value?.trim()) {
    return { startDate: "", endDate: "" };
  }
  const [startDate, endDate] = value.split("|");
  return {
    startDate: startDate ?? "",
    endDate: endDate || startDate || "",
  };
}
