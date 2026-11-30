import React, { useState, useRef, useMemo, useCallback, useEffect } from "react";
import { useRouter } from "next/router";
import { useSWRConfig } from "swr";
import apiClient from "@/lib/apiClient";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import multiMonthPlugin from "@fullcalendar/multimonth";
import interactionPlugin from "@fullcalendar/interaction";
import type { DateClickArg } from "@fullcalendar/interaction";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Globe,
  Clock,
  Calendar as CalendarIcon,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import CalendarEventDetailDialog from "@/components/calendar/calendar-event-detail-dialog";
import { CreateEventModal } from "@/components/events/create-event-modal";
import { CreateEventTrigger } from "@/components/events/create-event-trigger";
import ScheduleDemoModal from "@/components/leads/schedule-demo-modal";
import { useHeader } from "@/lib/HeaderContext";
import { useSidebar } from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  workspaceCalendarRange,
  type CalendarDisplayZone,
} from "@/lib/calendarEventInstant";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import toast from "react-hot-toast";

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface HubSpotCalendarMeeting {
  id: string;
  hubspot_meeting_id?: string;
  title: string;
  start: string;
  end: string;
  location?: string;
  body?: string;
  outcome?: string;
  hubspot_record_url?: string;
}

/** Row from GET /v1/demo-bookings/ (calendar range) */
export interface DemoBookingCalendarRow {
  id: string;
  lead_name: string;
  lead_email: string;
  company?: string;
  event_name: string;
  hubspot_meeting_id?: string;
  start_time: string;
  end_time: string;
  status: string;
  source?: string;
  mode?: string;
  meeting_link?: string;
  notes?: string;
  sales_rep?: string | null;
  calendar_provider?: string;
  calendar_event_id?: string;
  calendar_web_link?: string;
}

interface CalendarViewProps {
  events: any[];
  hubspotMeetings?: HubSpotCalendarMeeting[];
  demoBookings?: DemoBookingCalendarRow[];
  workspaceId?: string | null;
}

/** Injected once; avoids styled-jsx (can render as undefined if the transform is not applied). */
const CALENDAR_VIEW_GLOBAL_STYLES = `
  .fc {
    --fc-border-color: #e5e7eb;
    --fc-today-bg-color: #f9fafb;
    --fc-page-bg-color: #ffffff;
    --fc-neutral-bg-color: #ffffff;
    font-family: inherit;
    height: 100%;
    width: 100%;
  }
  .fc-view-harness,
  .fc-view-harness-active {
    width: 100% !important;
  }
  .fc .fc-toolbar {
    display: none;
  }
  .fc-theme-standard td,
  .fc-theme-standard th {
    border: 1px solid #e5e7eb;
  }
  .fc-col-header-cell {
    padding: 10px 0 8px;
    background: #ffffff;
    border-bottom: 1px solid #e5e7eb !important;
  }
  .fc-col-header-cell-cushion {
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    color: #6b7280;
    text-transform: uppercase;
    text-decoration: none;
  }
  .fc-col-header-cell.fc-day-sat .fc-col-header-cell-cushion,
  .fc-col-header-cell.fc-day-sun .fc-col-header-cell-cushion {
    color: #9ca3af;
  }
  .fc-timegrid-axis-cushion,
  .fc-timegrid-slot-label-cushion {
    font-size: 0.75rem;
    color: #6b7280;
    font-weight: 500;
  }
  .fc-daygrid-day-top {
    display: flex;
    flex-direction: row;
    justify-content: flex-end;
    align-items: flex-start;
  }
  .fc-daygrid-day-number {
    padding: 8px 10px !important;
    font-size: 0.875rem;
    font-weight: 500;
    color: #111827;
    text-decoration: none;
  }
  .fc-day-other .fc-daygrid-day-number {
    color: #9ca3af;
    font-weight: 400;
  }
  .fc-daygrid-day.fc-day-today {
    background: #f9fafb !important;
  }
  .fc-daygrid-day.fc-day-today .fc-daygrid-day-number {
    background-color: #111827;
    color: #ffffff !important;
    border-radius: 6px;
    width: 26px;
    height: 26px;
    margin: 6px 10px 0 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 !important;
    font-weight: 600;
    font-size: 0.8125rem;
  }
  .fc-timegrid-col.fc-day-today {
    background: #f9fafb;
  }
  .fc-col-header-cell.fc-day-today .fc-col-header-cell-cushion {
    color: #111827 !important;
    font-weight: 700;
  }
  .fc-timegrid .fc-col-header-cell.fc-day-today .fc-col-header-cell-cushion {
    background-color: #111827;
    color: #ffffff !important;
    border-radius: 6px;
    min-width: 32px;
    padding: 4px 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .fc-event.fc-event-pill {
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 0.75rem;
    font-weight: 500;
    border: none;
    box-shadow: none;
  }
  .fc-event-hubspot {
    background-color: #ff7a59 !important;
    color: #fff !important;
  }
  .fc-event-demo-booking {
    background-color: #8061FF !important;
    color: #fff !important;
  }
  .fc-daygrid-day-frame {
    min-height: 88px;
  }
  .fc-scrollgrid {
    border: none !important;
  }
  .fc-timegrid-now-indicator-line {
    border-color: #ef4444;
    border-width: 2px;
  }
  .fc-timegrid-now-indicator-arrow {
    border-color: #ef4444;
  }
  /* "+N more" day list: cap height and scroll instead of growing forever */
  .fc-more-popover {
    max-width: min(360px, calc(100vw - 24px));
    max-height: min(420px, 70vh) !important;
    display: flex !important;
    flex-direction: column !important;
    overflow: hidden !important;
    /* Keep below Radix detail dialog (z-50) if both ever open */
    z-index: 40 !important;
  }
  .fc-more-popover .fc-popover-header {
    flex-shrink: 0;
  }
  .fc-more-popover .fc-popover-body {
    flex: 1 1 auto;
    min-height: 0;
    max-height: min(360px, calc(70vh - 52px)) !important;
    overflow-x: hidden !important;
    overflow-y: auto !important;
    overscroll-behavior: contain;
    padding: 8px !important;
  }
  .fc-more-popover .fc-popover-body .fc-daygrid-event-harness {
    margin: 0 0 6px !important;
  }
  .fc-more-popover .fc-popover-body .fc-daygrid-event-harness:last-child {
    margin-bottom: 0 !important;
  }
  .fc-more-popover .fc-popover-body .fc-event {
    margin: 0 !important;
    border-radius: 6px !important;
  }
  /* Dark Mode Calendar Adaptations */
  .dark .fc {
    --fc-border-color: hsl(var(--border)) !important;
    --fc-today-bg-color: hsl(var(--muted) / 0.3) !important;
    --fc-page-bg-color: transparent !important;
    --fc-neutral-bg-color: hsl(var(--card)) !important;
  }
  .dark .fc-theme-standard td,
  .dark .fc-theme-standard th {
    border-color: hsl(var(--border)) !important;
  }
  .dark .fc-col-header-cell {
    background: hsl(var(--card)) !important;
    border-bottom: 1px solid hsl(var(--border)) !important;
  }
  .dark .fc-col-header-cell-cushion {
    color: hsl(var(--muted-foreground)) !important;
  }
  .dark .fc-col-header-cell.fc-day-sat .fc-col-header-cell-cushion,
  .dark .fc-col-header-cell.fc-day-sun .fc-col-header-cell-cushion {
    color: hsl(var(--muted-foreground) / 0.6) !important;
  }
  .dark .fc-daygrid-day-number {
    color: hsl(var(--foreground)) !important;
  }
  .dark .fc-day-other .fc-daygrid-day-number {
    color: hsl(var(--muted-foreground) / 0.5) !important;
  }
  .dark .fc-daygrid-day.fc-day-today {
    background: hsl(var(--muted) / 0.3) !important;
  }
  .dark .fc-daygrid-day.fc-day-today .fc-daygrid-day-number {
    background-color: hsl(var(--primary)) !important;
    color: hsl(var(--primary-foreground)) !important;
  }
  .dark .fc-timegrid-col.fc-day-today {
    background: hsl(var(--muted) / 0.25) !important;
  }
  .dark .fc-col-header-cell.fc-day-today .fc-col-header-cell-cushion {
    color: hsl(var(--foreground)) !important;
  }
  .dark .fc-timegrid .fc-col-header-cell.fc-day-today .fc-col-header-cell-cushion {
    background-color: hsl(var(--primary)) !important;
    color: hsl(var(--primary-foreground)) !important;
  }
  .dark .fc-timegrid-axis-cushion,
  .dark .fc-timegrid-slot-label-cushion {
    color: hsl(var(--muted-foreground)) !important;
  }
  .dark .fc-more-popover {
    background: hsl(var(--popover)) !important;
    border: 1px solid hsl(var(--border)) !important;
    color: hsl(var(--popover-foreground)) !important;
  }
  .dark .fc-more-popover .fc-popover-header {
    background: hsl(var(--card)) !important;
    color: hsl(var(--popover-foreground)) !important;
  }
`;

const HUBSPOT_EVENT_COLOR = "#ff7a59";
const DEMO_BOOKING_EVENT_COLOR = "#8061FF";

const CALENDAR_TOOLBAR =
  "box-border flex h-[55px] shrink-0 items-center border-b border-[#e5e7eb] dark:border-border bg-white dark:bg-card px-3 sm:px-4";

function CalendarLegendItem({
  color,
  label,
}: {
  color: string;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">
      <span
        className="h-2 w-2 shrink-0 rounded-sm"
        style={{ backgroundColor: color }}
        aria-hidden
      />
      {label}
    </span>
  );
}

export type CalendarContentFilter = "all" | "events" | "demos";

function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatLocalHm(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function buildDemoPrefillFromClick(click: {
  date: Date;
  allDay: boolean;
}): { date: string; startTime: string; endTime: string } {
  const date = formatLocalYmd(click.date);
  if (click.allDay) {
    return { date, startTime: "09:00", endTime: "10:00" };
  }
  const end = new Date(click.date.getTime() + 60 * 60 * 1000);
  return {
    date,
    startTime: formatLocalHm(click.date),
    endTime: formatLocalHm(end),
  };
}

const CalendarView: React.FC<CalendarViewProps> = ({
  events,
  hubspotMeetings = [],
  demoBookings = [],
  workspaceId = null,
}) => {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { setActions, clearHeader } = useHeader();
  const { state: sidebarState } = useSidebar();

  const calendarFilter: CalendarContentFilter = useMemo(() => {
    if (!router.isReady) return "all";
    const v = router.query.cal;
    const s = (Array.isArray(v) ? v[0] : v) || "";
    if (s === "events" || s === "demos") return s;
    return "all";
  }, [router.isReady, router.query.cal]);

  const setCalendarFilter = useCallback(
    (next: CalendarContentFilter) => {
      if (!router.isReady) return;
      const rawWs = router.query.workspaceId;
      const wsId = Array.isArray(rawWs) ? rawWs[0] : rawWs;
      if (!wsId) return;
      const base = workspacePath(wsId, "/calendar");
      const href =
        next === "all" ? base : `${base}?cal=${encodeURIComponent(next)}`;
      void router.push(href, undefined, { shallow: true });
    },
    [router],
  );

  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const calendarRef = useRef<FullCalendar>(null);
  const calendarContainerRef = useRef<HTMLDivElement>(null);

  const updateCalendarSize = useCallback(() => {
    calendarRef.current?.getApi()?.updateSize();
  }, []);

  const [currentView, setCurrentView] = useState("dayGridMonth");
  const [currentTitle, setCurrentTitle] = useState("");
  const [navLabel, setNavLabel] = useState("");
  const [rangeStart, setRangeStart] = useState<Date>(() => new Date());
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(() => new Date().getFullYear());

  const [createFlowOpen, setCreateFlowOpen] = useState(false);
  const [createClick, setCreateClick] = useState<{
    date: Date;
    allDay: boolean;
  } | null>(null);

  const [demoFlowOpen, setDemoFlowOpen] = useState(false);
  const [demoPrefill, setDemoPrefill] = useState<{
    date: string;
    startTime: string;
    endTime: string;
  } | null>(null);
  const [editingBooking, setEditingBooking] = useState<any>(null);

  const refreshDemoBookings = useCallback(() => {
    void mutate(
      (key) => Array.isArray(key) && key[0] === "calendar-demo-bookings",
      undefined,
      { revalidate: true },
    );
  }, [mutate]);

  const refreshEvents = useCallback(() => {
    void mutate(
      (key) => typeof key === "string" && key.startsWith("events-all-"),
      undefined,
      { revalidate: true },
    );
  }, [mutate]);

  const handleEdit = useCallback((event: any) => {
    const source = event.calendarSource;
    if (source === "workspace") {
      if (workspaceId && event.id) {
        router.push(workspacePath(workspaceId, `/${event.id}/edit`));
      }
    } else if (source === "demo_booking") {
      const dbId = event.demo_booking_id || event.id.replace("demo-", "");
      const startIso = event.start ? new Date(event.start).toISOString() : "";
      const endIso = event.end ? new Date(event.end).toISOString() : "";
      setEditingBooking({
        id: dbId,
        event_name: event.title?.split(" — ")?.[1] || event.title,
        start_time: startIso,
        end_time: endIso,
        notes: event.description || "",
        status: event.status || "scheduled",
        meeting_link: event.meeting_link || "",
        mode: event.mode || "",
        workspace_event: event.workspace_event || null,
      });
      setDemoFlowOpen(true);
    }
  }, [workspaceId, router]);

  const handleDelete = useCallback(async (event: any) => {
    const source = event.calendarSource;
    try {
      if (source === "workspace") {
        if (!workspaceId || !event.id) return;
        toast.loading("Deleting event...", { id: "deleting-event" });
        await apiClient.delete(`/v1/${workspaceId}/events/${event.id}/`);
        toast.success("Event deleted successfully", { id: "deleting-event" });
        refreshEvents();
      } else if (source === "demo_booking") {
        const dbId = event.demo_booking_id || event.id.replace("demo-", "");
        toast.loading("Deleting demo booking...", { id: "deleting-demo" });
        await apiClient.delete(`/v1/demo-bookings/${dbId}/delete/`);
        toast.success("Demo booking deleted successfully", { id: "deleting-demo" });
        refreshDemoBookings();
      }
    } catch (err: any) {
      console.error("Failed to delete:", err);
      toast.error(err.message || "Failed to delete event", { id: "deleting-event" });
      toast.error(err.message || "Failed to delete demo booking", { id: "deleting-demo" });
    }
  }, [workspaceId, refreshEvents, refreshDemoBookings]);

  useEffect(() => {
    if (!workspaceId) {
      setActions(null);
      return () => clearHeader();
    }

    if (calendarFilter === "demos") {
      setActions(
        <Button
          type="button"
          className="h-9 gap-2 rounded-lg px-4 font-semibold shadow-sm"
          onClick={() => {
            setDemoPrefill(null);
            setDemoFlowOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Schedule demo
        </Button>,
      );
    } else {
      setActions(
        <CreateEventTrigger
          workspaceId={workspaceId}
          className="h-9 gap-2 rounded-lg px-4 font-semibold shadow-sm"
        />,
      );
    }

    return () => clearHeader();
  }, [calendarFilter, workspaceId, setActions, clearHeader]);

  /** FullCalendar keeps a fixed width until updateSize — reflow on sidebar toggle / container resize. */
  useEffect(() => {
    const t = window.setTimeout(updateCalendarSize, 250);
    return () => window.clearTimeout(t);
  }, [sidebarState, updateCalendarSize]);

  useEffect(() => {
    const el = calendarContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    let frame = 0;
    const ro = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(updateCalendarSize);
    });
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [updateCalendarSize]);

  // FullCalendar only understands "local" and "UTC" unless a timezone plugin
  // is loaded. An IANA name such as Asia/Kolkata makes it treat a wall-clock
  // time as UTC, which shifts India by +5:30 (9:00 AM shows as 2:30 PM).
  const [timezone, setTimezone] = useState<CalendarDisplayZone>("local");
  const [timeFormat, setTimeFormat] = useState("12h");

  const closeFcMorePopover = useCallback(() => {
    const closeBtn = document.querySelector(
      ".fc-more-popover .fc-popover-close",
    ) as HTMLElement | null;
    if (closeBtn) {
      closeBtn.click();
      return;
    }
    document.querySelectorAll(".fc-more-popover").forEach((el) => el.remove());
  }, []);

  const handleEventClick = (info: any) => {
    // Close "+more" list so it does not sit on top of the details dialog.
    closeFcMorePopover();
    const eventData = info.event.extendedProps;
    setSelectedEvent({
      id: info.event.id,
      title: info.event.title,
      start: info.event.start,
      end: info.event.end,
      backgroundColor: info.event.backgroundColor,
      ...eventData,
    });
    setIsDialogOpen(true);
  };

  useEffect(() => {
    if (isDialogOpen) closeFcMorePopover();
  }, [isDialogOpen, closeFcMorePopover]);

  const workspaceFcEvents = useMemo(() => {
    return events.map((event) => {
      const range = workspaceCalendarRange(event);
      const startObj = range.start;
      const endObj = range.end;
      const isCompleted =
        String(event.status || "").toLowerCase() === "completed";
      const bg = isCompleted
        ? "#64748b"
        : event.category_color || "hsl(var(--primary))";

      return {
        id: event.id,
        title: event.name,
        start: startObj ?? undefined,
        end: endObj ?? undefined,
        allDay: range.allDay,
        backgroundColor: bg,
        borderColor: "transparent",
        textColor: event.category_color && !isCompleted ? undefined : "#ffffff",
        display: "block",
        classNames: ["fc-event-pill"],
        extendedProps: {
          calendarSource: "workspace" as const,
          description: event.description,
          venue_name: event.venue_name,
          address: event.address,
          city: event.city,
          country: event.country,
          status: event.status,
          category_name: event.category_name,
          owner: event.owner_name || "Myself",
          meeting_link: event.calendar_join_url || "",
          calendar_provider: event.calendar_provider || "",
          calendar_event_id: event.google_calendar_event_id || event.microsoft_calendar_event_id || "",
          calendar_web_link: event.calendar_web_link || "",
          invited_users: event.invited_users || [],
          organizer: event.organizer || [],
        },
      };
    });
  }, [events]);

  const demoFcEvents = useMemo(() => {
    return demoBookings.map((b) => {
      const title =
        b.event_name && b.event_name.trim()
          ? `${b.lead_name} — ${b.event_name}`
          : b.lead_name;
      return {
        id: `demo-${b.id}`,
        title,
        start: b.start_time,
        end: b.end_time,
        allDay: false,
        backgroundColor: DEMO_BOOKING_EVENT_COLOR,
        borderColor: "transparent",
        textColor: "#ffffff",
        display: "block",
        classNames: ["fc-event-pill", "fc-event-demo-booking"],
        extendedProps: {
          calendarSource: "demo_booking" as const,
          demo_booking_id: b.id,
          description: b.notes || "",
          venue_name: "",
          address: "",
          city: "",
          country: "",
          status: b.status,
          category_name: "Demo booking",
          owner: b.sales_rep || "—",
          lead_name: b.lead_name,
          lead_email: b.lead_email,
          meeting_link: b.meeting_link || "",
          demo_source: b.source || "",
          calendar_provider: b.calendar_provider || "",
          calendar_event_id: b.calendar_event_id || "",
          calendar_web_link: b.calendar_web_link || "",
          mode: b.mode || "",
          workspace_event: b.workspace_event || null,
        },
      };
    });
  }, [demoBookings]);

  const hubspotFcEvents = useMemo(() => {
    const syncedIds = new Set(
      demoBookings
        .map((d) => d.hubspot_meeting_id)
        .filter((x): x is string => Boolean(x && String(x).trim())),
    );
    return hubspotMeetings
      .filter((m) => {
        const mid = m.hubspot_meeting_id;
        if (!mid) return true;
        return !syncedIds.has(mid);
      })
      .map((m) => ({
        id: m.id,
        title: m.title,
        start: m.start,
        end: m.end,
        allDay: false,
        backgroundColor: HUBSPOT_EVENT_COLOR,
        borderColor: "transparent",
        textColor: "#ffffff",
        display: "block",
        classNames: ["fc-event-pill", "fc-event-hubspot"],
        extendedProps: {
          calendarSource: "hubspot" as const,
          description: m.body || "",
          venue_name: m.location || "",
          address: "",
          city: "",
          country: "",
          status: m.outcome || "scheduled",
          category_name: "HubSpot meeting",
          owner: "HubSpot",
          hubspot_record_url: m.hubspot_record_url || "",
        },
      }));
  }, [hubspotMeetings, demoBookings]);

  const formattedEvents = useMemo(() => {
    if (calendarFilter === "events") return workspaceFcEvents;
    if (calendarFilter === "demos")
      return [...demoFcEvents, ...hubspotFcEvents];
    return [...workspaceFcEvents, ...demoFcEvents, ...hubspotFcEvents];
  }, [
    calendarFilter,
    workspaceFcEvents,
    demoFcEvents,
    hubspotFcEvents,
  ]);

  const primaryViews = [
    { label: "Day", value: "timeGridDay" },
    { label: "Week", value: "timeGridWeek" },
    { label: "Month", value: "dayGridMonth" },
  ];

  const handleViewChange = (view: string) => {
    const calendarApi = calendarRef.current?.getApi();
    if (calendarApi) {
      calendarApi.changeView(view);
      setCurrentView(view);
      setCurrentTitle(calendarApi.view.title);
      requestAnimationFrame(updateCalendarSize);
    }
  };

  const handlePrev = () => {
    const calendarApi = calendarRef.current?.getApi();
    if (calendarApi) {
      calendarApi.prev();
      setCurrentTitle(calendarApi.view.title);
    }
  };

  const handleNext = () => {
    const calendarApi = calendarRef.current?.getApi();
    if (calendarApi) {
      calendarApi.next();
      setCurrentTitle(calendarApi.view.title);
    }
  };

  const handleToday = () => {
    const calendarApi = calendarRef.current?.getApi();
    if (calendarApi) {
      calendarApi.today();
      setCurrentTitle(calendarApi.view.title);
    }
  };

  const handleDateMenuOpenChange = (open: boolean) => {
    setDateMenuOpen(open);
    if (open) {
      // Prefer currentStart (true month) over getDate()/view.start which can
      // fall on trailing days of the previous month in dayGridMonth.
      const view = calendarRef.current?.getApi()?.view;
      const d = view?.currentStart ?? calendarRef.current?.getApi()?.getDate();
      if (d) setPickerYear(d.getFullYear());
    }
  };

  const shiftPickerYear = (delta: number) => {
    setPickerYear((y) => y + delta);
  };

  const handlePickMonth = (monthIndex: number) => {
    const calendarApi = calendarRef.current?.getApi();
    if (calendarApi) {
      // Date parts, not a local Date. A local midnight in a zone ahead of UTC
      // (e.g. IST) is still the previous UTC day, and FullCalendar reads that
      // instant in UTC, so the picked month opened as the month before.
      calendarApi.gotoDate([pickerYear, monthIndex, 1]);
      setCurrentTitle(calendarApi.view.title);
    }
    setDateMenuOpen(false);
  };

  const handleJumpToTodayFromMenu = () => {
    handleToday();
    setDateMenuOpen(false);
  };

  const handleDateClick = useCallback(
    (info: DateClickArg) => {
      if (!workspaceId) {
        toast.error("Workspace not loaded yet.");
        return;
      }
      const clickPayload = { date: new Date(info.date), allDay: info.allDay };
      if (calendarFilter === "demos") {
        setDemoPrefill(buildDemoPrefillFromClick(clickPayload));
        setDemoFlowOpen(true);
        return;
      }
      setCreateClick(clickPayload);
      setCreateFlowOpen(true);
    },
    [workspaceId, calendarFilter],
  );

  const createFlowExtraParams = useMemo(() => {
    if (!createClick) return {};
    const d = createClick.date;
    const start_date = formatLocalYmd(d);
    if (createClick.allDay) {
      return { start_date, end_date: start_date };
    }
    const end = new Date(d.getTime() + 60 * 60 * 1000);
    return {
      start_date,
      end_date: formatLocalYmd(end),
      start_time: formatLocalHm(d),
      end_time: formatLocalHm(end),
    };
  }, [createClick]);

  const anchorYear = rangeStart.getFullYear();
  const anchorMonth = rangeStart.getMonth();

  const showTodayInNav =
    currentView === "timeGridDay" || currentView === "timeGridWeek";

  const renderEventContent = useCallback((arg: any) => {
    const ep = arg.event.extendedProps || {};
    const src = ep.calendarSource;
    const isWs = src === "workspace";
    const isDemo = src === "demo_booking";
    const st = String(ep.status || "active").toLowerCase();
    const showWs = isWs && (st === "active" || st === "completed");
    return (
      <div className="fc-event-main-frame min-w-0 overflow-hidden">
        {arg.timeText ? (
          <div className="fc-event-time">{arg.timeText}</div>
        ) : null}
        <div className="flex min-w-0 items-center gap-1">
          <span className="fc-event-title min-w-0 truncate">{arg.event.title}</span>
          {showWs ? (
            <span
              className={cn(
                "shrink-0 rounded px-1 py-px text-[8px] font-extrabold uppercase leading-none tracking-wide",
                st === "completed"
                  ? "bg-slate-900/35 text-white"
                  : "bg-white/30 text-white",
              )}
            >
              {st === "completed" ? "Done" : "Active"}
            </span>
          ) : null}
          {isDemo ? (
            <span className="shrink-0 rounded bg-white/30 px-1 py-px text-[8px] font-bold uppercase leading-none tracking-wide text-white">
              Demo
            </span>
          ) : null}
        </div>
      </div>
    );
  }, []);

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-white">
      <style dangerouslySetInnerHTML={{ __html: CALENDAR_VIEW_GLOBAL_STYLES }} />

      {/* Toolbar: filter (left) | Day/Week/Month (center) | Options (right) */}
      <div className={CALENDAR_TOOLBAR}>
        <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex min-w-0 flex-wrap items-center justify-start gap-2">
            <span className="sr-only">Show on calendar</span>
            <div
              className="inline-flex max-w-full flex-wrap items-center gap-0.5"
              role="tablist"
              aria-label="What to show"
            >
              {(
                [
                  { key: "all" as const, label: "All" },
                  { key: "events" as const, label: "Events" },
                  { key: "demos" as const, label: "Demos" },
                ] as const
              ).map(({ key, label }) => {
                const active = calendarFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCalendarFilter(key)}
                    className={cn(
                      "rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap",
                      active
                        ? "bg-gray-100 text-gray-900"
                        : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div
            className="inline-flex justify-self-center gap-0.5"
            role="tablist"
            aria-label="Calendar view"
          >
            {primaryViews.map((v) => {
              const active = currentView === v.value;
              return (
                <button
                  key={v.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleViewChange(v.value)}
                  className={cn(
                    "min-w-[4rem] rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap",
                    active
                      ? "bg-gray-100 text-gray-900"
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
                  )}
                >
                  {v.label}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 gap-1 border-[#e5e7eb] bg-white px-4 text-sm font-medium text-gray-700 shadow-none hover:bg-gray-50"
                >
                  Options
                  <ChevronDown className="h-4 w-4 text-gray-400" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={() => handleViewChange("multiMonthYear")}
                >
                  Year view
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-gray-400">
                  <Globe className="h-3 w-3" /> Timezone
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={timezone}
                  onValueChange={(value) => {
                    if (value === "local" || value === "UTC") setTimezone(value);
                  }}
                >
                  <DropdownMenuRadioItem value="UTC" className="text-sm">
                    UTC
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="local" className="text-sm">
                    Local (
                    {Intl.DateTimeFormat().resolvedOptions().timeZone})
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-gray-400">
                  <Clock className="h-3 w-3" /> Time format
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={timeFormat}
                  onValueChange={setTimeFormat}
                >
                  <DropdownMenuRadioItem value="12h" className="text-sm">
                    12-hour
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="24h" className="text-sm">
                    24-hour
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* Legend + date row */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#e5e7eb] bg-white px-3 py-2 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <Popover open={dateMenuOpen} onOpenChange={handleDateMenuOpenChange}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-2 rounded-md px-2 py-1 text-left text-base font-semibold text-gray-900 transition-colors sm:text-lg",
                  "hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200",
                  dateMenuOpen && "bg-gray-50",
                )}
                aria-label="Choose month"
              >
                <CalendarIcon className="h-4 w-4 shrink-0 text-gray-500 sm:h-5 sm:w-5" />
                <span className="tabular-nums">{navLabel || currentTitle || "—"}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              className="w-[280px] border-[#e5e7eb] p-0 shadow-lg"
              align="start"
              sideOffset={8}
              onOpenAutoFocus={(e) => e.preventDefault()}
            >
              <div className="border-b border-[#e5e7eb] px-2 py-2">
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 rounded-md"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      shiftPickerYear(-1);
                    }}
                    aria-label="Previous year"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="min-w-[4rem] text-center text-sm font-semibold tabular-nums text-gray-900">
                    {pickerYear}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 rounded-md"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      shiftPickerYear(1);
                    }}
                    aria-label="Next year"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1 p-2">
                {MONTH_SHORT.map((label, monthIndex) => {
                  const isActive =
                    anchorYear === pickerYear && anchorMonth === monthIndex;
                  return (
                    <button
                      key={label}
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => handlePickMonth(monthIndex)}
                      className={cn(
                        "rounded-md py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200",
                        isActive && "bg-gray-100 text-gray-900 ring-1 ring-gray-200",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="border-t border-[#e5e7eb] px-2 py-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-full text-sm font-medium text-gray-700 hover:bg-gray-50 hover:text-gray-900"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={handleJumpToTodayFromMenu}
                >
                  Today
                </Button>
              </div>
            </PopoverContent>
          </Popover>

          <div
            className="hidden items-center gap-3 sm:flex"
            aria-label="Calendar legend"
          >
            <button
              type="button"
              onClick={() =>
                setCalendarFilter(
                  calendarFilter === "events" ? "all" : "events",
                )
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs transition-colors",
                calendarFilter === "events"
                  ? "bg-gray-100 text-gray-900"
                  : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
              )}
              aria-pressed={calendarFilter === "events"}
              title="Show events only"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-sm"
                style={{ backgroundColor: "hsl(var(--primary))" }}
                aria-hidden
              />
              Events
            </button>
            <button
              type="button"
              onClick={() =>
                setCalendarFilter(calendarFilter === "demos" ? "all" : "demos")
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs transition-colors",
                calendarFilter === "demos"
                  ? "bg-gray-100 text-gray-900"
                  : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
              )}
              aria-pressed={calendarFilter === "demos"}
              title="Show demos only"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-sm"
                style={{ backgroundColor: DEMO_BOOKING_EVENT_COLOR }}
                aria-hidden
              />
              Demos
            </button>
            {hubspotMeetings.length > 0 ? (
              <CalendarLegendItem
                color={HUBSPOT_EVENT_COLOR}
                label="HubSpot"
              />
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {showTodayInNav && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-md border-[#e5e7eb] px-3 text-sm font-medium text-gray-700 shadow-none hover:bg-gray-50"
              onClick={handleToday}
            >
              Today
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8 rounded-md border-[#e5e7eb] shadow-none hover:bg-gray-50"
            onClick={handlePrev}
            aria-label="Previous"
          >
            <ChevronLeft className="h-4 w-4 text-gray-600" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8 rounded-md border-[#e5e7eb] shadow-none hover:bg-gray-50"
            onClick={handleNext}
            aria-label="Next"
          >
            <ChevronRight className="h-4 w-4 text-gray-600" />
          </Button>
        </div>
      </div>

      <div
        ref={calendarContainerRef}
        className="relative min-h-0 w-full min-w-0 flex-1 p-0"
      >
        <FullCalendar
          ref={calendarRef}
          plugins={[
            dayGridPlugin,
            timeGridPlugin,
            multiMonthPlugin,
            interactionPlugin,
          ]}
          initialView="dayGridMonth"
          headerToolbar={false}
          events={formattedEvents}
          eventClick={handleEventClick}
          dateClick={handleDateClick}
          height="100%"
          dayMaxEvents={4}
          eventDisplay="block"
          nowIndicator
          editable={false}
          selectable={false}
          timeZone={timezone}
          slotLabelFormat={{
            hour: "numeric",
            minute: "2-digit",
            hour12: timeFormat === "12h",
            meridiem: timeFormat === "12h" ? "short" : false,
          }}
          eventTimeFormat={{
            hour: "numeric",
            minute: "2-digit",
            hour12: timeFormat === "12h",
            meridiem: timeFormat === "12h" ? "short" : false,
          }}
          eventContent={renderEventContent}
          slotDuration="00:30:00"
          datesSet={(info) => {
            setCurrentTitle(info.view.title);
            // dayGridMonth info.start is the first visible cell (often prior month).
            // currentStart is the true first day of the active month/period.
            setRangeStart(info.view.currentStart ?? info.start);
            const vt = info.view.type;
            if (vt === "multiMonthYear") {
              setNavLabel(String(info.view.currentStart.getFullYear()));
            } else if (vt === "dayGridMonth") {
              setNavLabel(
                info.view.currentStart.toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                }),
              );
            } else if (vt === "timeGridWeek") {
              const rs = info.start;
              const re = new Date(info.end);
              re.setMilliseconds(re.getMilliseconds() - 1);
              const a = rs.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
              });
              const b = re.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
              });
              setNavLabel(`${a} — ${b}`);
            } else if (vt === "timeGridDay") {
              setNavLabel(
                info.view.currentStart.toLocaleDateString("en-US", {
                  weekday: "long",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                }),
              );
            } else {
              setNavLabel(info.view.title);
            }
            setCurrentView(info.view.type);
            requestAnimationFrame(updateCalendarSize);
          }}
        />
      </div>

      <CreateEventModal
        open={createFlowOpen}
        onOpenChange={setCreateFlowOpen}
        workspaceId={workspaceId}
        extraParams={createFlowExtraParams}
      />

      {workspaceId ? (
        <ScheduleDemoModal
          isOpen={demoFlowOpen}
          onClose={() => {
            setDemoFlowOpen(false);
            setDemoPrefill(null);
            setEditingBooking(null);
          }}
          workspaceId={workspaceId}
          prefillSlot={demoPrefill}
          editingBooking={editingBooking}
          onSuccess={() => {
            refreshDemoBookings();
            setDemoFlowOpen(false);
            setDemoPrefill(null);
            setEditingBooking(null);
          }}
        />
      ) : null}

      <CalendarEventDetailDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        event={selectedEvent}
        timeFormat={timeFormat === "24h" ? "24h" : "12h"}
        displayTimeZone={timezone}
        workspaceId={workspaceId}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />
    </div>
  );
};

export default CalendarView;
