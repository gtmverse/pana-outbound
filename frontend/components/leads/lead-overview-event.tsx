import Link from "next/link";
import type { IconType } from "react-icons";
import {
  HiOutlineArrowTopRightOnSquare,
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineMapPin,
  HiOutlineTag,
} from "react-icons/hi2";
import { formatDateTime } from "@/lib/eventUtils";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";

function isValidEventDate(dateString: string | null | undefined) {
  if (!dateString) return false;
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return false;
  return d.getFullYear() >= 1980;
}

function formatEventDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
) {
  const hasStart = isValidEventDate(start);
  const hasEnd = isValidEventDate(end);
  if (!hasStart && !hasEnd) return "Dates TBA";

  const startFmt = hasStart ? formatDateTime(start) : null;
  const endFmt = hasEnd ? formatDateTime(end) : null;

  if (startFmt && endFmt) {
    if (startFmt.date === endFmt.date) return startFmt.date;
    return `${startFmt.date} – ${endFmt.date}`;
  }
  return startFmt?.date || endFmt?.date || "Dates TBA";
}

function formatLocation(event: {
  venue_name?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
}) {
  const venue = event.venue_name?.trim();
  const cityLine = [event.city, event.state, event.country]
    .filter(Boolean)
    .join(", ");
  const address = event.address?.trim();

  if (venue && cityLine) return `${venue} · ${cityLine}`;
  if (venue) return venue;
  if (address && cityLine) return `${address} · ${cityLine}`;
  if (address) return address;
  if (cityLine) return cityLine;
  return "Remote / TBD";
}

function EventDetailTile({
  label,
  value,
  icon: Icon,
  subValue,
}: {
  label: string;
  value: string;
  icon: IconType;
  subValue?: string;
}) {
  const isEmpty =
    value === "Dates TBA" ||
    value === "Remote / TBD" ||
    value === "Not set" ||
    value === "Uncategorized";

  return (
    <div className="rounded-xl border border-gray-200/90 bg-gray-50/40 px-3.5 py-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
      </div>
      <p
        className={cn(
          "mt-1.5 break-words text-sm leading-snug",
          isEmpty ? "text-gray-400" : "font-medium text-gray-900",
        )}
      >
        {value}
      </p>
      {subValue ? (
        <p className="mt-0.5 text-xs text-gray-500">{subValue}</p>
      ) : null}
    </div>
  );
}

interface LeadOverviewEventProps {
  lead: any;
  workspaceId: string;
}

export default function LeadOverviewEvent({
  lead,
  workspaceId,
}: LeadOverviewEventProps) {
  const event = lead?.event;
  const eventName = (event?.name || lead?.event_name || "").trim();
  if (!eventName && !event?.id) return null;

  const eventHref = event?.id
    ? workspacePath(workspaceId, `/${event.id}`)
    : null;

  const dateRange = formatEventDateRange(event?.start_date, event?.end_date);
  const location = event
    ? formatLocation(event)
    : lead?.city || lead?.country
      ? [lead.city, lead.country].filter(Boolean).join(", ")
      : "Remote / TBD";

  const category =
    typeof event?.category === "string" && event.category.trim()
      ? event.category.trim()
      : "Uncategorized";

  const startTime =
    event?.start_date && isValidEventDate(event.start_date)
      ? formatDateTime(event.start_date).time
      : null;
  const endTime =
    event?.end_date && isValidEventDate(event.end_date)
      ? formatDateTime(event.end_date).time
      : null;
  const timeRange =
    startTime && endTime && startTime !== "TBA" && endTime !== "TBA"
      ? `${startTime} – ${endTime}`
      : startTime && startTime !== "TBA"
        ? startTime
        : undefined;

  const addressLine = [event?.address, event?.venue_name]
    .filter((part) => typeof part === "string" && part.trim())
    .join(" · ");

  return (
    <section className="rounded-xl border border-[#e5e7eb] bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-[#e5e7eb] px-6 py-3.5 sm:px-8">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
            Linked event
          </p>
          <h3 className="mt-1 truncate text-base font-semibold text-gray-900">
            {eventName}
          </h3>
        </div>
        {eventHref ? (
          <Link
            href={eventHref}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900"
          >
            View event
            <HiOutlineArrowTopRightOnSquare className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>

      <div className="space-y-3 px-6 py-4 sm:px-8 sm:py-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <EventDetailTile
            label="Dates"
            icon={HiOutlineCalendarDays}
            value={dateRange}
            subValue={timeRange}
          />
          <EventDetailTile
            label="Location"
            icon={HiOutlineMapPin}
            value={location}
            subValue={
              addressLine &&
              addressLine !== location &&
              !location.includes(addressLine)
                ? addressLine
                : undefined
            }
          />
          <EventDetailTile
            label="Category"
            icon={HiOutlineTag}
            value={category}
          />
        </div>

        {Array.isArray(lead?.activations_attended) &&
        lead.activations_attended.length > 0 ? (
          <div className="rounded-xl border border-gray-200/90 bg-gray-50/40 px-3.5 py-3">
            <p className="text-xs font-medium text-gray-500">Activities attended</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {lead.activations_attended.map((row: any) => (
                <span
                  key={row.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-gray-100 bg-white px-2 py-1 text-xs font-medium text-gray-800"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: row.color || "#6B7280" }}
                    aria-hidden
                  />
                  {row.name}
                  {row.touchpoint_type_name ? (
                    <span className="font-normal text-gray-400">
                      {row.touchpoint_type_name}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {event?.venue_name || event?.address ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-gray-200 bg-gray-50/30 px-3.5 py-2.5">
            <HiOutlineBuildingOffice2
              className="mt-0.5 h-4 w-4 shrink-0 text-gray-400"
              aria-hidden
            />
            <div className="min-w-0 text-sm leading-relaxed text-gray-600">
              {event.venue_name ? (
                <span className="font-medium text-gray-900">
                  {event.venue_name}
                </span>
              ) : null}
              {event.venue_name && event.address ? (
                <span className="text-gray-400"> · </span>
              ) : null}
              {event.address ? <span>{event.address}</span> : null}
              {!event.venue_name && !event.address ? (
                <span className="text-gray-400">No venue details</span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
