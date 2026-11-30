// @ts-nocheck
import Link from "next/link";
import { useMemo, useState } from "react";
import { Calendar, MapPin, ChevronRight } from "lucide-react";
import { CreateEventModal } from "@/components/events/create-event-modal";
import {
  normalizeEventsList,
  useDashboardActiveEvents,
} from "@/lib/useDashboardActiveEvents";
import { workspacePath } from "@/lib/workspacePath";

function formatEventDate(startDate, endDate) {
  if (!startDate) return "";
  try {
    const s = new Date(startDate + "T12:00:00");
    const opts = { month: "short", day: "numeric", year: "numeric" };
    if (endDate && endDate !== startDate) {
      const e = new Date(endDate + "T12:00:00");
      return `${s.toLocaleDateString("en-US", opts)} – ${e.toLocaleDateString("en-US", opts)}`;
    }
    return s.toLocaleDateString("en-US", opts);
  } catch {
    return startDate;
  }
}

function upcomingFromActiveEvents(eventsPayload, limit) {
  const raw = normalizeEventsList(eventsPayload);
  const todayStr = new Date().toISOString().slice(0, 10);
  return raw
    .filter(
      (e) =>
        (e.status || "active") === "active" &&
        e.start_date &&
        String(e.start_date) >= todayStr,
    )
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
    .slice(0, limit);
}

export default function DashboardUpcomingEvents({
  workspaceId,
  /** Tighter layout and fewer cards (e.g. below Recent leads on dashboard). */
  compact = false,
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const limit = compact ? 4 : 8;

  const { data, error, isLoading } = useDashboardActiveEvents(workspaceId);

  const events = useMemo(
    () => upcomingFromActiveEvents(data, limit),
    [data, limit],
  );

  const shell = compact
    ? "w-full rounded-2xl border border-gray-200/80 bg-white p-4 shadow-sm"
    : "w-full rounded-2xl border border-gray-200/80 bg-white p-6 shadow-sm min-h-[260px]";

  const titleClass = compact
    ? "text-base font-semibold text-[#1a1a1a]"
    : "text-lg font-semibold text-[#1a1a1a]";

  const linkClass = compact
    ? "text-xs font-medium text-[#4f46e5] hover:underline w-fit"
    : "text-sm font-medium text-[#4f46e5] hover:underline w-fit";

  const gridClass = compact
    ? "grid grid-cols-2 gap-2 sm:grid-cols-2 lg:grid-cols-4"
    : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4";

  const cardClass = compact
    ? "flex flex-col gap-1 rounded-lg border border-[#e5e7eb] p-2.5 hover:border-primary/50 hover:shadow-sm transition-all group min-w-0"
    : "flex flex-col gap-2 rounded-xl border border-[#e5e7eb] p-4 hover:border-primary/50 hover:shadow-md transition-all group";

  const nameClass = compact
    ? "text-xs font-semibold text-[#1a1a1a] line-clamp-1 group-hover:text-primary"
    : "text-sm font-semibold text-[#1a1a1a] line-clamp-2 group-hover:text-primary";

  const metaClass = compact
    ? "flex items-center gap-1 text-[10px] text-[#6b7280]"
    : "flex items-center gap-1.5 text-xs text-[#6b7280]";

  const iconClass = compact ? "h-3 w-3 shrink-0" : "h-3.5 w-3.5 shrink-0";
  const chevronClass = compact
    ? "h-3.5 w-3.5 text-gray-300 shrink-0 group-hover:text-primary"
    : "h-4 w-4 text-gray-300 shrink-0 group-hover:text-primary";

  const skeletonCount = compact ? 4 : 4;
  const skeletonClass = compact
    ? "h-14 rounded-lg bg-gray-100 animate-pulse"
    : "h-24 rounded-xl bg-gray-100 animate-pulse";

  return (
    <div className={shell}>
      <div
        className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${compact ? "mb-2.5" : "mb-4"}`}
      >
        <h3 className={titleClass}>Upcoming events</h3>
        <Link href={workspacePath(workspaceId, "/events")} className={linkClass}>
          View all events
        </Link>
      </div>

      {isLoading && (
        <div className={gridClass}>
          {Array.from({ length: skeletonCount }, (_, i) => (
            <div key={i} className={skeletonClass} />
          ))}
        </div>
      )}

      {error && (
        <p
          className={compact ? "text-xs text-red-600" : "text-sm text-red-600"}
        >
          Could not load events.
        </p>
      )}

      {!isLoading && !error && events.length === 0 && (
        <p
          className={
            compact
              ? "text-xs text-[#6b7280] py-4 text-center  rounded-lg"
              : "text-sm text-[#6b7280] py-8 text-center rounded-xl"
          }
        >
          No upcoming events.{" "}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="text-[#4f46e5] font-medium hover:underline"
          >
            Create an event
          </button>
        </p>
      )}

      <CreateEventModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        workspaceId={workspaceId}
      />

      {!isLoading && !error && events.length > 0 && (
        <div className={gridClass}>
          {events.map((ev) => (
            <Link
              key={ev.id}
              href={workspacePath(workspaceId, `/${ev.id}`)}
              className={cardClass}
            >
              <div className="flex items-start justify-between gap-1">
                <h4 className={`${nameClass} min-w-0 flex-1`}>
                  {ev.name || "Untitled event"}
                </h4>
                <ChevronRight className={chevronClass} />
              </div>
              <div className={metaClass}>
                <Calendar className={iconClass} />
                <span className="truncate">
                  {formatEventDate(ev.start_date, ev.end_date)}
                </span>
              </div>
              {(ev.venue_name || ev.city) && (
                <div className={metaClass}>
                  <MapPin className={iconClass} />
                  <span className="truncate">{ev.venue_name || ev.city}</span>
                </div>
              )}
              {ev.event_type_name && !compact && (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9ca3af] mt-auto pt-1">
                  {ev.event_type_name}
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
