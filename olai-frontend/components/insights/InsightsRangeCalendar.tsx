// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function toYmd(d: Date) {
  return format(d, "yyyy-MM-dd");
}

function ymdInRange(ymd: string, a: string, b: string) {
  return ymd >= a && ymd <= b;
}

export default function InsightsRangeCalendar({
  startStr,
  endStr,
  onRangeComplete,
}: {
  startStr: string;
  endStr: string;
  onRangeComplete: (start: string, end: string) => void;
}) {
  const safeStart = startStr || format(new Date(), "yyyy-MM-dd");
  const [month, setMonth] = useState(() => startOfMonth(parseISO(safeStart)));
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    setPending(null);
  }, [startStr, endStr]);

  useEffect(() => {
    if (startStr) {
      setMonth(startOfMonth(parseISO(startStr)));
    }
  }, [startStr]);

  const days = useMemo(() => {
    const ms = startOfMonth(month);
    const me = endOfMonth(month);
    const gridStart = startOfWeek(ms, { weekStartsOn: 1 });
    const gridEnd = endOfWeek(me, { weekStartsOn: 1 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [month]);

  const weekDays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

  const handleDay = (d: Date) => {
    const ymd = toYmd(d);
    if (!pending) {
      setPending(ymd);
      return;
    }
    let a = pending;
    let b = ymd;
    if (b < a) [a, b] = [b, a];
    onRangeComplete(a, b);
    setPending(null);
  };

  return (
    <div className="w-[280px]">
      <div className="mb-2 flex items-center justify-between px-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => setMonth((m) => addMonths(m, -1))}
          aria-label="Previous month"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-semibold text-gray-900">
          {format(month, "MMMM yyyy")}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => setMonth((m) => addMonths(m, 1))}
          aria-label="Next month"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="mb-1 grid grid-cols-7 gap-0 text-center text-[10px] font-medium uppercase tracking-wide text-gray-500">
        {weekDays.map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const ymd = toYmd(d);
          const outside = !isSameMonth(d, month);
          const isPending = pending === ymd;
          const isRangeFill =
            !pending &&
            startStr &&
            endStr &&
            ymdInRange(ymd, startStr, endStr);
          const isStart = !pending && ymd === startStr;
          const isEnd = !pending && ymd === endStr && endStr !== startStr;

          return (
            <button
              key={ymd}
              type="button"
              onClick={() => handleDay(d)}
              className={cn(
                "h-8 rounded-md text-xs font-medium transition-colors",
                outside && "text-gray-300",
                !outside && "text-gray-900",
                isRangeFill && !isStart && !isEnd && "bg-primary/12 text-primary",
                (isStart || isEnd) && "bg-primary text-white hover:bg-primary",
                isPending && "ring-2 ring-primary ring-offset-1 ring-offset-white",
              )}
            >
              {format(d, "d")}
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 px-0.5 text-[11px] leading-snug text-gray-500">
        Choose a start date, then an end date. The range updates when both are
        selected.
      </p>
    </div>
  );
}
