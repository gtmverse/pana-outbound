import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  getPresetRange,
  resolveDashboardRange,
} from "@/lib/dashboardDateRange";

export type IndividualDatePreset = "all" | "last7" | "last30" | "quarter" | "year" | "custom";

const PRESETS: { id: IndividualDatePreset; label: string }[] = [
  { id: "all", label: "All" },
  { id: "last30", label: "Last 30 days" },
  { id: "last7", label: "Last 7 days" },
  { id: "quarter", label: "This quarter" },
  { id: "year", label: "This year" },
];

export function individualRangeLabel(
  preset: IndividualDatePreset,
  start: string,
  end: string,
) {
  const match = PRESETS.find((row) => row.id === preset);
  if (match) return match.label;
  if (!start || !end) return "Custom range";
  const fmt = (value: string) =>
    new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  return `${fmt(start)} – ${fmt(end)}`;
}

export function useIndividualDateRange(defaultPreset: IndividualDatePreset = "all") {
  const [preset, setPreset] = useState<IndividualDatePreset>(defaultPreset);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const resolved = resolveDashboardRange(preset, customStart, customEnd);

  function choosePreset(next: IndividualDatePreset) {
    if (next === "custom") {
      const fallback = getPresetRange("last30");
      setCustomStart(fallback.startStr);
      setCustomEnd(fallback.endStr);
    }
    setPreset(next);
  }

  return {
    preset,
    start: resolved.rangeStartStr as string,
    end: resolved.rangeEndStr as string,
    customStart,
    customEnd,
    setCustomStart,
    setCustomEnd,
    choosePreset,
    label: individualRangeLabel(
      preset,
      resolved.rangeStartStr,
      resolved.rangeEndStr,
    ),
  };
}

export function IndividualDateFilter({
  preset,
  start,
  end,
  customStart,
  customEnd,
  onPreset,
  onCustomStart,
  onCustomEnd,
}: {
  preset: IndividualDatePreset;
  start: string;
  end: string;
  customStart: string;
  customEnd: string;
  onPreset: (preset: IndividualDatePreset) => void;
  onCustomStart: (value: string) => void;
  onCustomEnd: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="h-9 min-w-[168px] justify-between border-gray-200 bg-white font-medium text-gray-900"
          >
            {individualRangeLabel(preset, start, end)}
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 text-gray-500" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {PRESETS.map((row) => (
            <DropdownMenuItem
              key={row.id}
              className="cursor-pointer"
              onSelect={() => onPreset(row.id)}
            >
              {row.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="cursor-pointer"
            onSelect={() => onPreset("custom")}
          >
            Custom range…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {preset === "custom" ? (
        <div className="flex items-center gap-2">
          <input
            type="date"
            className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
            value={customStart}
            onChange={(event) => onCustomStart(event.target.value)}
          />
          <span className="text-sm text-gray-500">to</span>
          <input
            type="date"
            className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
            value={customEnd}
            onChange={(event) => onCustomEnd(event.target.value)}
          />
        </div>
      ) : null}
    </div>
  );
}
