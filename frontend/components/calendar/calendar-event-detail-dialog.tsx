import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import {
  HiOutlineCalendarDays,
  HiOutlineGlobeAlt,
  HiOutlineInformationCircle,
  HiOutlineMapPin,
  HiOutlineUser,
} from "react-icons/hi2";
// Custom SVG components for brand icons to prevent import/package issues
function TeamsIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" fill="#5b5fc7" stroke="none" />
      <circle cx="9" cy="7" r="4" fill="#5b5fc7" stroke="none" />
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function GoogleMeetIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M23 7l-7 5 7 5V7z" fill="#00ac47" stroke="none" />
      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" fill="#00ac47" stroke="none" />
      <path d="M23 7l-7 5 7 5V7z" />
      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
    </svg>
  );
}
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CalendarDisplayZone } from "@/lib/calendarEventInstant";
import { workspacePath } from "@/lib/workspacePath";

const DIALOG_SHELL =
  "max-w-[440px] gap-0 overflow-hidden rounded-lg border border-[#e5e7eb] bg-white p-0 shadow-xl outline-none focus:outline-none [&>button]:right-3 [&>button]:top-3 [&>button]:flex [&>button]:h-7 [&>button]:w-7 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-md [&>button]:text-gray-400 [&>button]:opacity-100 [&>button]:hover:bg-gray-100 [&>button]:hover:text-gray-600 [&>button]:focus:ring-2 [&>button]:focus:ring-gray-200 [&>button]:focus:ring-offset-0";

function RecordRow({
  icon: Icon,
  label,
  children,
}: {
  icon: IconType;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[1rem_5.25rem_minmax(0,1fr)] items-start gap-x-2.5 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
      <span className="truncate pt-0.5 text-sm text-gray-500">{label}</span>
      <div className="min-w-0 text-sm text-gray-900">{children}</div>
    </div>
  );
}

function SourceBadge({
  source,
  categoryName,
}: {
  source?: "workspace" | "hubspot" | "demo_booking";
  categoryName?: string;
}) {
  if (source === "demo_booking") {
    return (
      <span className="inline-flex items-center rounded-md bg-[#8061FF]/10 px-2 py-0.5 text-xs font-medium text-[#8061FF]">
        Demo booking
      </span>
    );
  }
  if (source === "hubspot") {
    return (
      <span
        className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium text-white"
        style={{ backgroundColor: "#ff7a59" }}
      >
        HubSpot
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
      {categoryName || "Event"}
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const isDone =
    normalized === "completed" || normalized === "done" || normalized === "cancelled";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
        isDone ? "bg-gray-100 text-gray-600" : "bg-emerald-50 text-emerald-700",
      )}
    >
      {status}
    </span>
  );
}

export function formatCalendarEventStatus(
  raw: string | undefined,
  source: "workspace" | "hubspot" | "demo_booking",
): string {
  if (raw == null || raw === "") return "—";
  if (source === "hubspot") {
    return String(raw)
      .replace(/_/g, " ")
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  }
  if (source === "demo_booking") {
    return String(raw)
      .replace(/-/g, " ")
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  }
  const s = String(raw).toLowerCase();
  if (s === "active") return "Active";
  if (s === "completed") return "Completed";
  if (s === "cancelled" || s === "canceled") return "Cancelled";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface CalendarSelectedEvent {
  id?: string;
  title?: string;
  start?: string | Date;
  end?: string | Date;
  calendarSource?: "workspace" | "hubspot" | "demo_booking";
  category_name?: string;
  status?: string;
  description?: string;
  venue_name?: string;
  address?: string;
  city?: string;
  country?: string;
  owner?: string;
  lead_name?: string;
  lead_email?: string;
  meeting_link?: string;
  hubspot_record_url?: string;
  calendar_provider?: string;
  calendar_event_id?: string;
  calendar_web_link?: string;
  invited_users?: any[];
  organizer?: any;
}

interface CalendarEventDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: CalendarSelectedEvent | null;
  timeFormat: "12h" | "24h";
  displayTimeZone?: CalendarDisplayZone;
  workspaceId?: string | null;
  onEdit?: (event: CalendarSelectedEvent) => void;
  onDelete?: (event: CalendarSelectedEvent) => void;
}

export default function CalendarEventDetailDialog({
  open,
  onOpenChange,
  event,
  timeFormat,
  displayTimeZone = "local",
  workspaceId,
  onEdit,
  onDelete,
}: CalendarEventDetailDialogProps) {
  if (!event) return null;

  const source = event.calendarSource ?? "workspace";
  const statusLabel = formatCalendarEventStatus(event.status, source);
  const hour12 = timeFormat === "12h";

  const startDate = event.start ? new Date(event.start) : null;
  const endDate = event.end ? new Date(event.end) : null;

  const zoneOptions =
    displayTimeZone === "UTC" ? { timeZone: "UTC" as const } : {};

  const whenPrimary =
    startDate &&
    !Number.isNaN(startDate.getTime()) &&
    startDate.toLocaleString([], {
      weekday: "long",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12,
      ...zoneOptions,
    });

  const whenEnd =
    endDate &&
    !Number.isNaN(endDate.getTime()) &&
    endDate.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12,
      ...zoneOptions,
    });

  const locationLine = [event.venue_name, event.address]
    .filter(Boolean)
    .join(", ");
  const locationMeta = [event.city, event.country].filter(Boolean).join(", ");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={DIALOG_SHELL}>
        <DialogHeader className="space-y-2 border-b border-[#e5e7eb] px-5 pb-3 pt-4 text-left">
          <DialogTitle className="pr-6 text-base font-semibold leading-snug text-gray-900">
            {event.title}
          </DialogTitle>
          <div className="flex flex-wrap items-center gap-1.5">
            <SourceBadge source={source} categoryName={event.category_name} />
            <StatusBadge status={statusLabel} />
          </div>
        </DialogHeader>

        <div className="divide-y divide-[#e5e7eb] px-5">
          {whenPrimary ? (
            <RecordRow icon={HiOutlineCalendarDays} label="When">
              <p>{whenPrimary}</p>
              {whenEnd ? (
                <p className="mt-0.5 text-xs text-gray-500">Ends {whenEnd}</p>
              ) : null}
            </RecordRow>
          ) : null}

          {(source === "demo_booking" || source === "workspace") && event.meeting_link ? (
            <RecordRow icon={HiOutlineGlobeAlt} label="Link">
              <div className="flex items-center gap-2">
                {event.calendar_provider === "microsoft" ? (
                  <TeamsIcon className="h-4 w-4 text-[#5b5fc7] shrink-0" aria-hidden />
                ) : event.calendar_provider === "google" ? (
                  <GoogleMeetIcon className="h-4 w-4 text-[#00ac47] shrink-0" aria-hidden />
                ) : null}
                <a
                  href={event.meeting_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all font-medium text-[#8061FF] underline-offset-2 hover:underline"
                >
                  Join meeting
                </a>
              </div>
            </RecordRow>
          ) : null}

          {(event.venue_name || event.city) && (
            <RecordRow icon={HiOutlineMapPin} label="Location">
              {locationLine ? <p>{locationLine}</p> : null}
              {locationMeta ? (
                <p className="mt-0.5 text-xs text-gray-500">{locationMeta}</p>
              ) : null}
            </RecordRow>
          )}

          {event.description ? (
            <RecordRow
              icon={HiOutlineInformationCircle}
              label={source === "hubspot" ? "Notes" : "Description"}
            >
              <p className="whitespace-pre-wrap leading-relaxed text-gray-700">
                {event.description}
              </p>
            </RecordRow>
          ) : null}

          <RecordRow icon={HiOutlineUser} label="Organizer">
            {source === "demo_booking" ? (
              <p className="font-medium">{event.owner && event.owner !== "—" ? event.owner : "—"}</p>
            ) : (
              <p className="font-medium">{event.owner || "—"}</p>
            )}
          </RecordRow>

          {source === "demo_booking" ? (
            <RecordRow icon={HiOutlineUser} label="Attendees">
              <div className="space-y-0.5">
                <p className="font-medium">{event.lead_name || "—"}</p>
                {event.lead_email ? (
                  <p className="truncate text-xs text-gray-500">
                    {event.lead_email}
                  </p>
                ) : null}
              </div>
            </RecordRow>
          ) : event.invited_users && event.invited_users.length > 0 ? (
            <RecordRow icon={HiOutlineUser} label="Attendees">
              <div className="flex flex-wrap gap-1 pt-0.5">
                {event.invited_users.map((email: any, idx: number) => {
                  const emailStr = typeof email === "string" ? email : email?.email || "";
                  return emailStr ? (
                    <span
                      key={idx}
                      className="inline-flex items-center rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700"
                    >
                      {emailStr}
                    </span>
                  ) : null;
                })}
              </div>
            </RecordRow>
          ) : null}
        </div>

        <DialogFooter className="gap-2 border-t border-[#e5e7eb] px-5 py-3 sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-3 text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus-visible:ring-gray-200"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          {(source === "workspace" || source === "demo_booking") && onEdit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-3 text-gray-700 hover:bg-gray-50 border-[#e5e7eb]"
              onClick={() => {
                onOpenChange(false);
                onEdit(event);
              }}
            >
              Edit
            </Button>
          )}
          {(source === "workspace" || source === "demo_booking") && onDelete && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-8 px-3"
              onClick={() => {
                if (window.confirm("Are you sure you want to delete this event?")) {
                  onOpenChange(false);
                  onDelete(event);
                }
              }}
            >
              Delete
            </Button>
          )}
          {source === "hubspot" ? (
            <Button
              type="button"
              size="sm"
              className="h-8 border-0 px-3 font-medium text-white shadow-none hover:opacity-95 focus-visible:ring-[#ff7a59] focus-visible:ring-offset-0"
              style={{ backgroundColor: "#ff7a59" }}
              disabled={!event.hubspot_record_url}
              onClick={() => {
                if (event.hubspot_record_url) {
                  window.open(
                    event.hubspot_record_url,
                    "_blank",
                    "noopener,noreferrer",
                  );
                }
              }}
            >
              Open in HubSpot
            </Button>
          ) : source === "demo_booking" ? (
            <Button
              type="button"
              size="sm"
              className="h-8 bg-gray-900 px-3 font-medium text-white shadow-none hover:bg-gray-800 focus-visible:ring-gray-300 focus-visible:ring-offset-0"
              onClick={() => {
                if (workspaceId) {
                  window.location.href = workspacePath(
                    workspaceId,
                    "/demo-bookings",
                  );
                }
              }}
            >
              Demo bookings
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="h-8 bg-gray-900 px-3 font-medium text-white shadow-none hover:bg-gray-800 focus-visible:ring-gray-300 focus-visible:ring-offset-0"
              onClick={() => {
                if (event.id && workspaceId) {
                  window.location.href = workspacePath(
                    workspaceId,
                    `/${event.id}`,
                  );
                }
              }}
            >
              View event
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
