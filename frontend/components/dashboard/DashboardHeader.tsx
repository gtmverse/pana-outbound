// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useDashboardFilters } from "@/contexts/DashboardFiltersContext";
import {
  normalizeEventsList,
  useDashboardFilterEvents,
} from "@/lib/useDashboardActiveEvents";
import { getPresetRange } from "@/lib/dashboardDateRange";
import { useHeader } from "@/lib/HeaderContext";

function periodButtonLabel(datePreset, rangeStartStr, rangeEndStr) {
  if (datePreset === "all") return "All";
  if (datePreset === "last7") return "Last 7 days";
  if (datePreset === "last30") return "Last 30 days";
  if (datePreset === "quarter") return "This quarter";
  if (datePreset === "year") return "This year";
  const s = new Date(`${rangeStartStr}T12:00:00`);
  const e = new Date(`${rangeEndStr}T12:00:00`);
  const opts = { month: "short", day: "numeric", year: "numeric" };
  return `${s.toLocaleDateString("en-US", opts)} – ${e.toLocaleDateString("en-US", opts)}`;
}

function sortEventsByDateDesc(events) {
  return [...events].sort((a, b) => {
    const da = a.start_date || "";
    const db = b.start_date || "";
    if (da !== db) return db.localeCompare(da);
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
}

function eventMatchesQuery(ev, query) {
  if (!query) return true;
  const name = String(ev.name || "").toLowerCase();
  return name.includes(query);
}

export default function DashboardHeader({
  workspaceId,
  isRefreshing = false,
}: {
  workspaceId?: string;
  /** True while dashboard aggregates are revalidating (e.g. after filter change). */
  isRefreshing?: boolean;
}) {
  const {
    datePreset,
    setDatePreset,
    customRangeStart,
    customRangeEnd,
    setCustomRange,
    eventId,
    setEventId,
    rangeStartStr,
    rangeEndStr,
  } = useDashboardFilters();

  const { setRefreshing } = useHeader();
  const [eventMenuOpen, setEventMenuOpen] = useState(false);
  const [eventSearch, setEventSearch] = useState("");
  const eventSearchRef = useRef(null);

  useEffect(() => {
    setRefreshing(Boolean(isRefreshing));
    return () => setRefreshing(false);
  }, [isRefreshing, setRefreshing]);

  const { data: eventsPayload } = useDashboardFilterEvents(workspaceId);

  const eventsList = normalizeEventsList(eventsPayload);

  const sortedEvents = useMemo(
    () => sortEventsByDateDesc(eventsList),
    [eventsList],
  );

  const filteredEvents = useMemo(() => {
    const query = eventSearch.trim().toLowerCase();
    return sortedEvents.filter((ev) => eventMatchesQuery(ev, query));
  }, [sortedEvents, eventSearch]);

  const { activeEvents, completedEvents } = useMemo(() => {
    const active = [];
    const completed = [];
    for (const ev of filteredEvents) {
      if ((ev.status || "active") === "completed") completed.push(ev);
      else active.push(ev);
    }
    return { activeEvents: active, completedEvents: completed };
  }, [filteredEvents]);

  const selectedEventLabel =
    eventId === "all"
      ? "All events"
      : (sortedEvents.find((ev) => String(ev.id) === String(eventId))?.name ??
        "Event");

  const showEventSearch = sortedEvents.length > 5;

  const handleEventMenuOpenChange = (open) => {
    setEventMenuOpen(open);
    if (!open) setEventSearch("");
  };

  const pickCustomPreset = () => {
    const r = getPresetRange("last30");
    setCustomRange(r.startStr, r.endStr);
    setDatePreset("custom");
  };

  const renderEventItems = (events) =>
    events.map((ev) => (
      <DropdownMenuItem
        key={String(ev.id)}
        className="cursor-pointer"
        onSelect={() => setEventId(String(ev.id))}
      >
        <span className="truncate">{ev.name || "Untitled event"}</span>
      </DropdownMenuItem>
    ));

  return (
    <div
      className={`relative flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${isRefreshing ? "pt-1" : ""}`}
    >
      {/* Loader moved to top-level MainLayout via HeaderContext */}
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 text-left text-[20px] font-semibold leading-snug text-gray-900">
          <span className="shrink-0 text-[20px] leading-none" aria-hidden>
            👋
          </span>
          <span className="min-w-0 truncate sm:whitespace-nowrap">
            Welcome back! Here&apos;s your event performance overview.
          </span>
        </p>
      </div>

      <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-[#e5e7eb] dark:border-border min-w-[168px] justify-between font-medium text-[#1a1a1a] dark:text-foreground dark:bg-card"
              >
                {periodButtonLabel(datePreset, rangeStartStr, rangeEndStr)}
                <ChevronDown className="w-4 h-4 ml-2 text-gray-600 dark:text-gray-400 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="z-[9999] w-56">
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setDatePreset("all")}
              >
                All
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setDatePreset("last7")}
              >
                Last 7 days
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setDatePreset("last30")}
              >
                Last 30 days
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setDatePreset("quarter")}
              >
                This quarter
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setDatePreset("year")}
              >
                This year
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={pickCustomPreset}
              >
                Custom range…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {datePreset === "custom" && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                className="border border-[#e5e7eb] rounded-md px-2 py-1.5 text-sm h-9 bg-white"
                value={customRangeStart}
                onChange={(e) =>
                  setCustomRange(
                    e.target.value,
                    customRangeEnd || e.target.value,
                  )
                }
              />
              <span className="text-sm text-[#6b7280]">to</span>
              <input
                type="date"
                className="border border-[#e5e7eb] rounded-md px-2 py-1.5 text-sm h-9 bg-white"
                value={customRangeEnd}
                onChange={(e) =>
                  setCustomRange(
                    customRangeStart || e.target.value,
                    e.target.value,
                  )
                }
              />
            </div>
          )}
        </div>

        <DropdownMenu
          open={eventMenuOpen}
          onOpenChange={handleEventMenuOpenChange}
          modal={false}
        >
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="border-[#e5e7eb] dark:border-border min-w-[160px] max-w-[240px] justify-between font-medium text-[#1a1a1a] dark:text-foreground dark:bg-card"
            >
              <span className="truncate">{selectedEventLabel}</span>
              <ChevronDown className="w-4 h-4 ml-2 text-gray-600 dark:text-gray-400 shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="z-[9999] w-72 overflow-hidden p-0"
            onOpenAutoFocus={(event) => {
              if (showEventSearch) {
                event.preventDefault();
                eventSearchRef.current?.focus();
              }
            }}
          >
            {showEventSearch ? (
              <div
                className="sticky top-0 z-10 border-b border-gray-100 bg-white p-2"
                onPointerDown={(event) => event.preventDefault()}
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                  <Input
                    ref={eventSearchRef}
                    value={eventSearch}
                    onChange={(e) => setEventSearch(e.target.value)}
                    placeholder="Search events…"
                    className="h-8 border-gray-200 pl-8 text-sm shadow-none focus-visible:ring-1"
                    onKeyDown={(e) => e.stopPropagation()}
                  />
                </div>
              </div>
            ) : null}
            <div className="max-h-64 overflow-y-auto py-1">
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setEventId("all")}
              >
                All events
              </DropdownMenuItem>
              {activeEvents.length > 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs font-medium text-gray-500">
                    Active
                  </DropdownMenuLabel>
                  {renderEventItems(activeEvents)}
                </>
              ) : null}
              {completedEvents.length > 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs font-medium text-gray-500">
                    Completed
                  </DropdownMenuLabel>
                  {renderEventItems(completedEvents)}
                </>
              ) : null}
              {sortedEvents.length > 0 && filteredEvents.length === 0 ? (
                <div className="px-2 py-3 text-xs text-gray-500">
                  No events match your search
                </div>
              ) : null}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
