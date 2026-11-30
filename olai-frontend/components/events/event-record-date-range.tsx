import { useEffect, useState } from "react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { Loader2 } from "lucide-react";
import {
  formatPickerDate,
  parsePickerDate,
} from "@/components/ui/date-picker";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import { cn } from "@/lib/utils";

function toInputDate(value?: string | null): string {
  if (!value) return "";
  const trimmed = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  try {
    const date = new Date(trimmed);
    if (Number.isNaN(date.getTime())) return "";
    return date.toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

function toDateRange(
  startDate?: string | null,
  endDate?: string | null,
): DateRange | undefined {
  const from = parsePickerDate(toInputDate(startDate));
  const to = parsePickerDate(toInputDate(endDate));
  if (!from && !to) return undefined;
  return { from, to };
}

function formatRangeLabel(
  startDate?: string | null,
  endDate?: string | null,
): string {
  const range = toDateRange(startDate, endDate);
  if (range?.from && range?.to) {
    return `${format(range.from, "LLL dd, y")} - ${format(range.to, "LLL dd, y")}`;
  }
  if (range?.from) return format(range.from, "LLL dd, y");
  return "—";
}

interface EventRecordDateRangeProps {
  startDate?: string | null;
  endDate?: string | null;
  canEdit?: boolean;
  onSave: (payload: {
    start_date: string | null;
    end_date: string | null;
  }) => Promise<void>;
}

export default function EventRecordDateRange({
  startDate,
  endDate,
  canEdit = false,
  onSave,
}: EventRecordDateRangeProps) {
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<DateRange | undefined>(() =>
    toDateRange(startDate, endDate),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setRange(toDateRange(startDate, endDate));
    }
  }, [startDate, endDate, open]);

  const handleOpenChange = async (nextOpen: boolean) => {
    if (!nextOpen && open) {
      const nextStart = formatPickerDate(range?.from);
      const nextEnd = formatPickerDate(range?.to);
      const savedStart = toInputDate(startDate);
      const savedEnd = toInputDate(endDate);

      if (nextStart !== savedStart || nextEnd !== savedEnd) {
        try {
          setSaving(true);
          await onSave({
            start_date: nextStart || null,
            end_date: nextEnd || null,
          });
        } finally {
          setSaving(false);
        }
      }
    }

    setOpen(nextOpen);
  };

  const label = formatRangeLabel(startDate, endDate);
  const isEmpty = label === "—";

  if (!canEdit) {
    return (
      <span
        className={cn(
          "block truncate text-sm",
          isEmpty ? "italic text-gray-400" : "text-gray-900",
        )}
      >
        {label}
      </span>
    );
  }

  return (
    <div className="relative min-w-0">
      <DatePickerWithRange
        open={open}
        onOpenChange={(nextOpen) => void handleOpenChange(nextOpen)}
        value={range}
        onChange={setRange}
        numberOfMonths={2}
        defaultMonth={range?.from ?? range?.to}
        placeholder="Pick dates"
        showIcon={false}
        triggerClassName="h-auto w-full border-transparent bg-transparent px-1 py-0.5 shadow-none hover:border-gray-200 hover:bg-gray-50 focus-visible:ring-gray-200"
      />
      {saving ? (
        <Loader2 className="pointer-events-none absolute right-1 top-1/2 h-3 w-3 -translate-y-1/2 animate-spin text-gray-400" />
      ) : null}
    </div>
  );
}
