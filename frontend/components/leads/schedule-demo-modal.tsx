"use client";

import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import apiClient from "@/lib/apiClient";
import { integrationsClient, useProviderConnected } from "@/lib/integrations";
import { getMeUserId } from "@/lib/meProfile";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { workspacePath } from "@/lib/workspacePath";
import { ButtonLoader } from "@/components/ui/loader";
import { toast } from "react-hot-toast";
import {
  DEMO_MEETING_MODES,
  demoModeNeedsMeetingLink,
  normalizeDemoMode,
} from "@/lib/demo-meeting-modes";
import { buildCalendlySchedulingUrlWithUtm } from "@/lib/calendlySchedulingUrl";
import { cn } from "@/lib/utils";
import {
  HiOutlineCalendarDays,
  HiOutlineCheckCircle,
  HiOutlineLink,
  HiOutlineMagnifyingGlass,
} from "react-icons/hi2";
import type { IconType } from "react-icons";
import {
  DemoLeadPicker,
  type DemoLeadSuggestion,
} from "@/components/leads/demo-lead-picker";
import { DemoDateTimeFields } from "@/components/leads/demo-datetime-fields";
import { DatePicker } from "@/components/ui/date-picker";
import {
  chiliPiperClient,
  missingFieldsFromError,
  type ChiliPiperMissingField,
  type ChiliPiperRouting,
} from "@/lib/integrations/chiliPiper";

/** Single calendar day + start/end times; API receives ISO 8601 start_time / end_time */
const DEFAULT_FORM = {
  /** Maps to DemoBooking.event_name */
  event_name: "Demo Session",
  lead_name: "",
  lead_email: "",
  company: "",
  date: "",
  startTime: "",
  endTime: "",
  mode: "google_meet",
  notes: "",
  meeting_link: "",
  status: "scheduled",
};

export type EditableDemoBooking = {
  id: string;
  event_name?: string;
  start_time: string;
  end_time: string;
  mode?: string;
  meeting_link?: string;
  notes?: string;
  status?: string;
  workspace_event?: { id: string; name?: string | null } | null;
};

type CalendlyEventType = {
  uri: string;
  name: string;
  slug?: string;
  scheduling_url?: string;
};

type CalendlySlot = {
  start_time: string;
  end_time?: string;
  duration_ms?: number;
  status?: string;
  invitees_remaining?: number;
};

type HubSpotDuration = {
  ms: number;
  minutes: number;
  label: string;
};

/** Build ISO string from local date (YYYY-MM-DD) + time (HH:mm) */
function localDateTimeToIso(dateStr: string, timeStr: string): string | null {
  if (!dateStr?.trim() || !timeStr?.trim()) return null;
  const [y, mo, d] = dateStr.split("-").map((n) => parseInt(n, 10));
  const [hh, mm] = timeStr.split(":").map((n) => parseInt(n, 10));
  if (
    [y, mo, d, hh, mm].some((n) => Number.isNaN(n)) ||
    mo < 1 ||
    mo > 12 ||
    d < 1 ||
    d > 31
  ) {
    return null;
  }
  const dt = new Date(y, mo - 1, d, hh, mm, 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

/** Fill date + time inputs from stored ISO strings (same local calendar day). */
function isoRangeToFormParts(startIso: string, endIso: string) {
  const ds = new Date(startIso);
  const de = new Date(endIso);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${ds.getFullYear()}-${pad(ds.getMonth() + 1)}-${pad(ds.getDate())}`;
  return {
    date,
    startTime: `${pad(ds.getHours())}:${pad(ds.getMinutes())}`,
    endTime: `${pad(de.getHours())}:${pad(de.getMinutes())}`,
  };
}

function formatSlotLabel(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

type HubSpotSchedulingPage = {
  id: string;
  name: string;
  slug?: string;
  link?: string;
  type?: string;
  type_label?: string;
  organizer_name?: string;
  default_link?: boolean;
};

function hubspotPageTypeLabel(page: HubSpotSchedulingPage): string {
  return page.type_label?.trim() || "Meeting";
}

function preferredHubspotDurationMs(durations: HubSpotDuration[]): number | null {
  if (!durations.length) return null;
  return (
    durations.find((item) => item.minutes === 30)?.ms ??
    durations.find((item) => item.minutes === 15)?.ms ??
    durations[0].ms
  );
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, mo, d] = dateStr.split("-").map((n) => parseInt(n, 10));
  const dt = new Date(y, mo - 1, d);
  dt.setDate(dt.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

/** Days of a rep's Chili Piper slots fetched per routing; dates inside it reuse that routing. */
const CHILI_PIPER_WINDOW_DAYS = 14;

/** YYYY-MM-DD of an ISO instant in the browser's zone. */
function localDateKey(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Start of a YYYY-MM-DD day in the browser's zone — or now, if that day is today. */
function dayStartIso(dateStr: string): string {
  if (dateStr === todayDateInputValue()) return new Date().toISOString();
  const [y, mo, d] = dateStr.split("-").map((n) => parseInt(n, 10));
  return new Date(y, mo - 1, d).toISOString();
}

function todayDateInputValue() {
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
}

function hasBookableSchedulingUrl(et: CalendlyEventType) {
  return Boolean(et.scheduling_url?.trim());
}

const CALENDLY_MANUAL_BOOKING_NOTE =
  "Calendly: scheduling link shared manually (Scheduling API requires a paid Calendly plan). Share the link with the lead; the demo will update when they book.";

function calendlySchedulingLimitedStorageKey(workspaceId: string) {
  return `calendly-scheduling-limited:${workspaceId}`;
}

function isCalendlySchedulingLimitedError(err: unknown): boolean {
  const e = err as {
    code?: string;
    details?: { code?: string; error?: string; message?: string };
    message?: string;
    status?: number;
  };
  if (
    e?.code === "calendly_scheduling_api_unavailable" ||
    e?.details?.code === "calendly_scheduling_api_unavailable"
  ) {
    return true;
  }
  if (e?.status === 403) return true;
  const msg = (
    e?.message ||
    e?.details?.message ||
    e?.details?.error ||
    ""
  ).toLowerCase();
  return (
    (msg.includes("scheduling api") && msg.includes("paid")) ||
    (msg.includes("programmatic calendly") && msg.includes("paid")) ||
    msg.includes("paid calendly plan") ||
    msg.includes("permission denied") ||
    msg.includes("you do not have permission") ||
    msg.includes("unknown calendly error") ||
    msg.includes("plan doesn't support") ||
    msg.includes("plan does not support")
  );
}

const CALENDLY_LIMITED_TOAST =
  "Your Calendly plan doesn't support in-app booking. Enter date/time and paste your Calendly scheduling link, then create the demo.";

function isCalendlyEventTypeInactiveError(err: unknown): boolean {
  const e = err as {
    code?: string;
    details?: { code?: string; message?: string };
    message?: string;
  };
  if (
    e?.code === "calendly_event_type_inactive" ||
    e?.details?.code === "calendly_event_type_inactive"
  ) {
    return true;
  }
  const msg = (e?.message || e?.details?.message || "").toLowerCase();
  return msg.includes("not active") || msg.includes("inactive");
}

function isCalendlySlotUnavailableError(err: unknown): boolean {
  const e = err as {
    code?: string;
    details?: { code?: string; error?: string };
    message?: string;
    status?: number;
  };
  if (
    e?.code === "calendly_slot_unavailable" ||
    e?.details?.code === "calendly_slot_unavailable"
  ) {
    return true;
  }
  if (e?.status === 409) {
    const msg = (e?.message || e?.details?.error || "").toLowerCase();
    return msg.includes("no longer available") || msg.includes("choose another slot");
  }
  return false;
}

function isDemoBookingOverlapError(err: unknown): boolean {
  const e = err as {
    code?: string;
    details?: { code?: string; error?: string };
    message?: string;
    status?: number;
  };
  if (
    e?.code === "demo_booking_time_overlap" ||
    e?.details?.code === "demo_booking_time_overlap"
  ) {
    return true;
  }
  if (e?.status === 409) {
    const msg = (e?.message || e?.details?.error || "").toLowerCase();
    return msg.includes("already scheduled during this time");
  }
  return false;
}

function isBookableCalendlySlot(slot: CalendlySlot): boolean {
  const slotStatus = (slot.status || "").trim().toLowerCase();
  if (slotStatus && slotStatus !== "available") return false;
  if (
    slot.invitees_remaining != null &&
    slot.invitees_remaining <= 0
  ) {
    return false;
  }
  return true;
}

function isGoogleCalendarDemoError(err: unknown): boolean {
  const e = err as {
    code?: string;
    details?: { code?: string; error?: string };
    message?: string;
  };
  const code = e?.code || e?.details?.code || "";
  return (
    code === "google_calendar_not_connected" ||
    code === "google_calendar_reconnect_required" ||
    code === "google_oauth_not_configured" ||
    code === "google_calendar_api_error" ||
    code === "google_calendar_bad_request" ||
    code === "google_calendar_error"
  );
}

function googleCalendarDemoErrorMessage(err: unknown): string {
  const e = err as {
    details?: { error?: string; code?: string };
    message?: string;
  };
  return (
    e?.details?.error ||
    e?.message ||
    "Could not create the Google Calendar event. Check Google Calendar connection in Settings → Integrations."
  );
}

const CALENDLY_SLOT_TAKEN_TOAST =
  "That time slot was just taken. Pick another time — availability has been refreshed.";
const DEMO_OVERLAP_TOAST =
  "Another demo is already scheduled at this time in your workspace. Choose a different slot.";

function appendCalendlyManualNote(notes: string): string {
  if (notes.includes(CALENDLY_MANUAL_BOOKING_NOTE)) return notes;
  const trimmed = notes.trim();
  return trimmed
    ? `${trimmed}\n\n${CALENDLY_MANUAL_BOOKING_NOTE}`
    : CALENDLY_MANUAL_BOOKING_NOTE;
}

const DEMO_STATUS_OPTIONS = [
  { value: "scheduled", label: "Scheduled" },
  { value: "completed", label: "Attended" },
  { value: "cancelled", label: "Cancelled" },
  { value: "no-show", label: "No-show" },
  { value: "rescheduled", label: "Rescheduled" },
] as const;

function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <Label
      htmlFor={htmlFor}
      className="text-sm font-medium text-gray-900"
    >
      {children}
    </Label>
  );
}

function IntegrationHint({
  icon: Icon,
  children,
}: {
  icon: IconType;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-2.5 text-sm leading-relaxed">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
      <div className="min-w-0 text-gray-500">{children}</div>
    </div>
  );
}

function SettingsLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="font-medium text-gray-700 underline-offset-2 hover:text-gray-900 hover:underline"
    >
      {children}
    </Link>
  );
}

interface ScheduleDemoModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** When omitted, guest name/email fields are shown for manual demo creation. */
  lead?: any | null;
  workspaceId: string;
  onSuccess: () => void;
  /** When set, the sheet updates this booking instead of creating one */
  editingBooking?: EditableDemoBooking | null;
  /** Pre-fill date/time when creating from calendar (YYYY-MM-DD, HH:mm). */
  prefillSlot?: {
    date: string;
    startTime: string;
    endTime: string;
  } | null;
  /** When set, Calendly scheduling links include utm_content for event attribution. */
  attributionEvent?: { id: string; name?: string | null } | null;
}

function isNestedPickerTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("[data-radix-popper-content-wrapper]") ||
    target.closest("[data-radix-select-content]") ||
    target.closest("[data-radix-popover-content]"),
  );
}

/**
 * One date + start/end time (same day). Shadcn DatePicker + TimePicker inside
 * a right-side Shadcn Dialog; nested pickers use popoverModal={false} so they stay usable.
 */
export default function ScheduleDemoModal({
  isOpen,
  onClose,
  lead = null,
  workspaceId,
  onSuccess,
  editingBooking = null,
  prefillSlot = null,
  attributionEvent: attributionEventProp = null,
}: ScheduleDemoModalProps) {
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({ ...DEFAULT_FORM });
  const [selectedEventTypeUri, setSelectedEventTypeUri] = useState("");
  const [selectedSlot, setSelectedSlot] = useState<CalendlySlot | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<CalendlySlot[]>([]);
  const [slotsRefreshKey, setSlotsRefreshKey] = useState(0);
  const [calendlySchedulingLimited, setCalendlySchedulingLimited] =
    useState(false);
  const [selectedLead, setSelectedLead] = useState<DemoLeadSuggestion | null>(
    null,
  );
  const [assignToSelf, setAssignToSelf] = useState(true);
  const [assignedMemberId, setAssignedMemberId] = useState("");
  const [selectedHubspotPageId, setSelectedHubspotPageId] = useState("");
  const [hubspotPageSearch, setHubspotPageSearch] = useState("");
  const [hubspotDurations, setHubspotDurations] = useState<HubSpotDuration[]>([]);
  const [hubspotDurationMs, setHubspotDurationMs] = useState<number | null>(null);
  const [hubspotSlotsOffline, setHubspotSlotsOffline] = useState(false);
  const [selectedWorkspaceEventId, setSelectedWorkspaceEventId] = useState("");
  const calendlyProbeRef = useRef(false);

  const isEdit = Boolean(editingBooking?.id);
  const hasLinkedLead = Boolean(lead?.id);
  const effectiveLead = hasLinkedLead ? lead : selectedLead;
  const hasEffectiveLead = Boolean(effectiveLead?.id);

  const attributionEvent = useMemo(() => {
    if (attributionEventProp?.id) return attributionEventProp;
    const ev = lead?.event;
    if (ev?.id) {
      return {
        id: String(ev.id),
        name: ev.name || lead?.event_name || null,
      };
    }
    return null;
  }, [attributionEventProp, lead?.event, lead?.event_name]);

  type WorkspaceEventRow = { id: string; name?: string | null };

  const { data: workspaceEventsRaw, isLoading: workspaceEventsLoading } = useSWR(
    isOpen && workspaceId ? ["schedule-demo-workspace-events", workspaceId] : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/`, {
        params: { page_size: 500 },
      }),
  );

  const workspaceEvents = useMemo((): WorkspaceEventRow[] => {
    const raw = Array.isArray(workspaceEventsRaw)
      ? workspaceEventsRaw
      : workspaceEventsRaw?.results || workspaceEventsRaw?.data || [];
    return Array.isArray(raw) ? raw : [];
  }, [workspaceEventsRaw]);

  const calendlyLinkWithUtm = (schedulingUrl: string, utmMedium = "demo_manual") =>
    buildCalendlySchedulingUrlWithUtm(schedulingUrl, attributionEvent, {
      utmMedium,
    });

  const integrationsHref = workspacePath(workspaceId, "/settings/integrations");

  const { data: userData } = useSWR(
    isOpen ? "schedule-demo-user-profile" : null,
    () => apiClient.getMe(),
  );
  const currentUserId = getMeUserId(userData);
  const isIndividualPlan = getPlanSegmentFromMe(userData) === "individual";

  const { connected: calendlyConnected } = useProviderConnected(
    workspaceId,
    "calendly",
    { enabled: isOpen, userId: currentUserId },
  );

  const { connected: gcalConnected } = useProviderConnected(
    workspaceId,
    "google-calendar",
    { enabled: isOpen, userId: currentUserId },
  );

  const { connected: hubspotConnected } = useProviderConnected(
    workspaceId,
    "hubspot",
    { enabled: isOpen },
  );

  type WorkspaceMemberRow = {
    user: string;
    user_name?: string;
    user_email?: string;
  };

  const { data: workspaceMembersRaw } = useSWR(
    isOpen && workspaceId && formData.mode === "google_meet" && !isEdit
      ? ["schedule-demo-ws-members", workspaceId]
      : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const workspaceMembers = useMemo((): WorkspaceMemberRow[] => {
    if (Array.isArray(workspaceMembersRaw)) return workspaceMembersRaw;
    return workspaceMembersRaw?.results || workspaceMembersRaw?.data || [];
  }, [workspaceMembersRaw]);

  const assignableMembers = useMemo(
    () =>
      workspaceMembers.filter(
        (member) =>
          member.user && String(member.user) !== String(currentUserId ?? ""),
      ),
    [workspaceMembers, currentUserId],
  );

  const memberLabel = (member: WorkspaceMemberRow) =>
    member.user_name?.trim() || member.user_email || "Team member";

  const { connected: mscalConnected } = useProviderConnected(
    workspaceId,
    "microsoft-calendar",
    { enabled: isOpen, userId: currentUserId },
  );

  const { connected: chiliPiperConnected } = useProviderConnected(
    workspaceId,
    "chili-piper",
    { enabled: isOpen },
  );

  // Chili Piper: router → rep → that rep's open times → book. Times come from
  // routing the lead to the picked rep, so one routing serves a 14-day window.
  const [cpRouterSlug, setCpRouterSlug] = useState("");
  const [cpPersonId, setCpPersonId] = useState("");
  const [cpRouting, setCpRouting] = useState<ChiliPiperRouting | null>(null);
  /** "router|person|first day" the routing above was made for. */
  const [cpRoutingKey, setCpRoutingKey] = useState("");
  const [cpRoutingLoading, setCpRoutingLoading] = useState(false);
  const [cpMissingFields, setCpMissingFields] = useState<ChiliPiperMissingField[]>([]);
  const [cpOverrides, setCpOverrides] = useState<Record<string, string>>({});
  const [cpRetryKey, setCpRetryKey] = useState(0);
  const [cpSelectedSlot, setCpSelectedSlot] = useState("");

  const useChiliPiperSlots =
    formData.mode === "chili_piper" && chiliPiperConnected && !isEdit;

  const {
    data: cpRoutersResult,
    isLoading: cpRoutersLoading,
    error: cpRoutersError,
  } = useSWR(
    isOpen && workspaceId && useChiliPiperSlots
      ? ["chili-piper-routers-modal", workspaceId]
      : null,
    () => chiliPiperClient.getRouters(workspaceId),
  );
  const cpRouters = useMemo(
    () => (cpRoutersResult?.routers || []).filter((router) => router.accepts_routing),
    [cpRoutersResult],
  );
  const cpDefaultRouterSlug = cpRoutersResult?.default_router_slug || "";

  const {
    data: cpPeopleResult,
    isLoading: cpPeopleLoading,
    error: cpPeopleError,
  } = useSWR(
    isOpen && useChiliPiperSlots && cpRouterSlug
      ? ["chili-piper-router-people", workspaceId, cpRouterSlug]
      : null,
    () => chiliPiperClient.getRouterPeople(workspaceId, cpRouterSlug),
  );
  const cpPeople = cpPeopleResult?.people ?? [];
  const cpPerson = cpPeople.find((person) => person.user_id === cpPersonId) || null;

  const resetChiliPiperPerson = () => {
    setCpPersonId("");
    setCpRouting(null);
    setCpRoutingKey("");
    setCpSelectedSlot("");
  };

  const selectCpRouter = (slug: string) => {
    if (slug === cpRouterSlug) return;
    setCpRouterSlug(slug);
    resetChiliPiperPerson();
    // Router-specific fields don't carry over to another router.
    setCpMissingFields([]);
    setCpOverrides({});
  };

  const selectCpPerson = (userId: string) => {
    if (userId === cpPersonId) return;
    resetChiliPiperPerson();
    setCpPersonId(userId);
  };

  useEffect(() => {
    if (!useChiliPiperSlots || !cpRouters.length) return;
    if (cpRouters.some((router) => router.slug === cpRouterSlug)) return;
    selectCpRouter(
      cpRouters.find((router) => router.slug === cpDefaultRouterSlug)?.slug ||
        cpRouters[0].slug,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useChiliPiperSlots, cpRouters, cpRouterSlug, cpDefaultRouterSlug]);

  useEffect(() => {
    if (
      !useChiliPiperSlots ||
      !effectiveLead?.id ||
      !cpRouterSlug ||
      !cpPersonId ||
      !formData.date
    ) {
      return;
    }
    const [router, person, windowStart] = cpRoutingKey.split("|");
    if (
      router === cpRouterSlug &&
      person === cpPersonId &&
      windowStart &&
      formData.date >= windowStart &&
      formData.date < addDaysToDateStr(windowStart, CHILI_PIPER_WINDOW_DAYS)
    ) {
      return;
    }

    let cancelled = false;
    setCpRoutingLoading(true);
    setCpSelectedSlot("");
    void chiliPiperClient
      .book(workspaceId, {
        lead_id: String(effectiveLead.id),
        router_slug: cpRouterSlug,
        assignee_user_id: cpPersonId,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined,
        form_overrides: Object.keys(cpOverrides).length ? cpOverrides : undefined,
        interval: {
          starts_at: dayStartIso(formData.date),
          duration: `${CHILI_PIPER_WINDOW_DAYS} days`,
        },
      })
      .then((routing) => {
        if (cancelled) return;
        setCpRouting(routing);
        setCpRoutingKey(`${cpRouterSlug}|${cpPersonId}|${formData.date}`);
        setCpMissingFields([]);
      })
      .catch((error: any) => {
        if (cancelled) return;
        setCpRouting(null);
        const missing = missingFieldsFromError(error);
        if (missing.length > 0) {
          setCpMissingFields(missing);
          toast.error("This router needs a few more fields for this lead");
        } else {
          toast.error(error?.message || "Chili Piper could not find times for this rep");
        }
      })
      .finally(() => {
        if (!cancelled) setCpRoutingLoading(false);
      });

    return () => {
      cancelled = true;
      setCpRoutingLoading(false);
    };
    // cpOverrides is read only when routing; "Try again" bumps cpRetryKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    useChiliPiperSlots,
    effectiveLead?.id,
    cpRouterSlug,
    cpPersonId,
    formData.date,
    cpRoutingKey,
    cpRetryKey,
    workspaceId,
  ]);

  const cpSlotsForDay = useMemo(
    () =>
      (cpRouting?.start_times || []).filter(
        (slot) => localDateKey(slot) === formData.date,
      ),
    [cpRouting, formData.date],
  );
  /** First later day with open times — offered when the picked day has none. */
  const cpNextOpenSlot = useMemo(
    () =>
      (cpRouting?.start_times || []).find(
        (slot) => localDateKey(slot) > formData.date,
      ) || null,
    [cpRouting, formData.date],
  );

  const {
    data: hubspotPagesResult,
    isLoading: hubspotPagesLoading,
    error: hubspotPagesRequestError,
  } = useSWR(
    isOpen && workspaceId && hubspotConnected && formData.mode === "hubspot"
      ? ["hubspot-meeting-links-modal", workspaceId]
      : null,
    async () => {
      const res = await integrationsClient.getHubSpotMeetingLinks(workspaceId);
      return {
        pages: (res?.meeting_links || []) as HubSpotSchedulingPage[],
        error: typeof res?.error === "string" ? res.error : null,
      };
    },
  );

  const hubspotPages = hubspotPagesResult?.pages ?? [];
  const selectedHubspotPage = useMemo(
    () => hubspotPages.find((page) => page.id === selectedHubspotPageId) || null,
    [hubspotPages, selectedHubspotPageId],
  );
  const hubspotPagesError =
    hubspotPagesResult?.error ||
    (hubspotPagesRequestError
      ? "Could not load HubSpot scheduling pages."
      : null);
  const filteredHubspotPages = useMemo(() => {
    const q = hubspotPageSearch.trim().toLowerCase();
    if (!q) return hubspotPages;
    return hubspotPages.filter((page) => {
      const haystack = [
        page.name,
        page.slug,
        page.organizer_name,
        hubspotPageTypeLabel(page),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [hubspotPages, hubspotPageSearch]);

  const { data: eventTypesData } = useSWR(
    isOpen && workspaceId && calendlyConnected
      ? ["calendly-event-types-modal", workspaceId]
      : null,
    async () => {
      const r = await integrationsClient.getCalendlyEventTypes(workspaceId);
      return (r?.event_types ?? []) as CalendlyEventType[];
    },
  );
  const eventTypes = Array.isArray(eventTypesData) ? eventTypesData : [];
  const bookableEventTypes = useMemo(
    () => eventTypes.filter(hasBookableSchedulingUrl),
    [eventTypes],
  );

  const markCalendlySchedulingLimited = () => {
    setCalendlySchedulingLimited(true);
    try {
      localStorage.setItem(
        calendlySchedulingLimitedStorageKey(workspaceId),
        "1",
      );
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (!isOpen || !workspaceId) return;
    try {
      setCalendlySchedulingLimited(
        localStorage.getItem(
          calendlySchedulingLimitedStorageKey(workspaceId),
        ) === "1",
      );
    } catch {
      setCalendlySchedulingLimited(false);
    }
  }, [isOpen, workspaceId]);

  useEffect(() => {
    if (!isOpen) {
      calendlyProbeRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (
      !isOpen ||
      formData.mode !== "calendly" ||
      !calendlyConnected ||
      calendlySchedulingLimited ||
      isEdit ||
      !bookableEventTypes.length ||
      calendlyProbeRef.current
    ) {
      return;
    }

    calendlyProbeRef.current = true;
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const startDate = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    const endDate = addDaysToDateStr(startDate, 6);
    const probeEventType = bookableEventTypes[0]?.uri;
    if (!probeEventType) {
      calendlyProbeRef.current = false;
      return;
    }

    void integrationsClient
      .tryGetCalendlyAvailableTimes(workspaceId, {
        event_type_uri: probeEventType,
        start_date: startDate,
        end_date: endDate,
      })
      .then((result) => {
        if (!result.ok && isCalendlySchedulingLimitedError(result.error)) {
          markCalendlySchedulingLimited();
        } else if (!result.ok) {
          calendlyProbeRef.current = false;
        }
      });
  }, [
    isOpen,
    formData.mode,
    calendlyConnected,
    calendlySchedulingLimited,
    isEdit,
    eventTypes,
    bookableEventTypes,
    workspaceId,
  ]);

  const handleCalendlyEventTypeChange = (uri: string) => {
    setSelectedEventTypeUri(uri);
    const et = bookableEventTypes.find((item) => item.uri === uri);
    if (et?.scheduling_url) {
      setFormData((prev) => ({
        ...prev,
        meeting_link: calendlyLinkWithUtm(et.scheduling_url),
      }));
    }
  };

  const applyHubspotSchedulingPage = (page: HubSpotSchedulingPage) => {
    setSelectedHubspotPageId(page.id);
    setSelectedSlot(null);
    setAvailableSlots([]);
    setHubspotSlotsOffline(false);
    setFormData((prev) => ({
      ...prev,
      event_name: page.name?.trim() || prev.event_name,
      meeting_link: page.link?.trim() || prev.meeting_link,
      date: prev.date || todayDateInputValue(),
    }));
  };

  useEffect(() => {
    if (!isOpen || isEdit || formData.mode !== "hubspot" || !hubspotPages.length) {
      return;
    }
    const stillValid = hubspotPages.some(
      (page) => page.id === selectedHubspotPageId,
    );
    if (selectedHubspotPageId && stillValid) return;
    const preferred =
      hubspotPages.find((page) => page.default_link) || hubspotPages[0];
    applyHubspotSchedulingPage(preferred);
  }, [isOpen, isEdit, formData.mode, hubspotPages, selectedHubspotPageId]);

  useEffect(() => {
    if (
      !isOpen ||
      isEdit ||
      !calendlyConnected ||
      calendlySchedulingLimited ||
      formData.mode !== "calendly"
    ) {
      return;
    }
    if (!bookableEventTypes.length) return;
    const stillValid = bookableEventTypes.some(
      (et) => et.uri === selectedEventTypeUri,
    );
    if (!selectedEventTypeUri || !stillValid) {
      handleCalendlyEventTypeChange(bookableEventTypes[0].uri);
    }
    if (!formData.date) {
      setFormData((prev) => ({ ...prev, date: todayDateInputValue() }));
    }
  }, [
    isOpen,
    isEdit,
    calendlyConnected,
    calendlySchedulingLimited,
    formData.mode,
    formData.date,
    bookableEventTypes,
    selectedEventTypeUri,
  ]);

  const useCalendlySlots =
    formData.mode === "calendly" &&
    calendlyConnected &&
    !isEdit &&
    !calendlySchedulingLimited;
  const useHubspotSlots =
    formData.mode === "hubspot" &&
    hubspotConnected &&
    !isEdit &&
    Boolean(selectedHubspotPage?.slug);

  const useCalendlyManualLink =
    formData.mode === "calendly" &&
    calendlyConnected &&
    !isEdit &&
    calendlySchedulingLimited;

  const useGoogleAutoMeet =
    formData.mode === "google_meet" && gcalConnected && !isEdit;
  const useMicrosoftAutoTeams =
    formData.mode === "microsoft_teams" && mscalConnected && !isEdit;

  useEffect(() => {
    if (assignToSelf || assignedMemberId || !assignableMembers.length) return;
    setAssignedMemberId(String(assignableMembers[0].user));
  }, [assignToSelf, assignedMemberId, assignableMembers]);

  const refreshCalendlySlots = () => {
    setSelectedSlot(null);
    setSlotsRefreshKey((key) => key + 1);
  };

  useEffect(() => {
    if (!isOpen) return;
    if (editingBooking?.id && editingBooking.start_time && editingBooking.end_time) {
      const { date, startTime, endTime } = isoRangeToFormParts(
        editingBooking.start_time,
        editingBooking.end_time,
      );
      setFormData({
        event_name: editingBooking.event_name?.trim() || "Demo Session",
        lead_name: "",
        lead_email: "",
        company: "",
        date,
        startTime,
        endTime,
        mode: (() => {
          const mode = normalizeDemoMode(editingBooking.mode);
          if (
            isIndividualPlan &&
            mode !== "google_meet" &&
            mode !== "in_person"
          ) {
            return "google_meet";
          }
          return mode;
        })(),
        notes: editingBooking.notes || "",
        meeting_link: editingBooking.meeting_link || "",
        status: editingBooking.status || "scheduled",
      });
      setSelectedWorkspaceEventId(
        editingBooking.workspace_event?.id
          ? String(editingBooking.workspace_event.id)
          : attributionEvent?.id
            ? String(attributionEvent.id)
            : "",
      );
    } else {
      const defaultMode = isIndividualPlan
        ? "google_meet"
        : calendlyConnected
          ? "calendly"
          : gcalConnected
            ? "google_meet"
            : hubspotConnected
              ? "hubspot"
              : DEFAULT_FORM.mode;
      setFormData({
        ...DEFAULT_FORM,
        mode: defaultMode,
        date: prefillSlot?.date || todayDateInputValue(),
        startTime: prefillSlot?.startTime || "",
        endTime: prefillSlot?.endTime || "",
        lead_name:
          lead?.display_name ||
          [lead?.first_name, lead?.last_name].filter(Boolean).join(" ") ||
          "",
        lead_email: lead?.email || "",
        company: lead?.company || "",
      });
      setSelectedEventTypeUri("");
      setSelectedSlot(null);
      setAvailableSlots([]);
      setSelectedLead(null);
      setAssignToSelf(true);
      setAssignedMemberId("");
      setSelectedHubspotPageId("");
      setHubspotPageSearch("");
      setHubspotDurations([]);
      setHubspotDurationMs(null);
      setHubspotSlotsOffline(false);
      setCpRouterSlug("");
      resetChiliPiperPerson();
      setCpMissingFields([]);
      setCpOverrides({});
      setSelectedWorkspaceEventId(
        attributionEvent?.id ? String(attributionEvent.id) : "",
      );
    }
  }, [
    isOpen,
    lead?.id,
    editingBooking?.id,
    prefillSlot?.date,
    prefillSlot?.startTime,
    prefillSlot?.endTime,
    calendlyConnected,
    gcalConnected,
    hubspotConnected,
    isIndividualPlan,
    lead?.display_name,
    lead?.email,
    lead?.company,
    lead?.first_name,
    lead?.last_name,
    editingBooking?.start_time,
    editingBooking?.end_time,
    editingBooking?.event_name,
    editingBooking?.mode,
    editingBooking?.notes,
    editingBooking?.meeting_link,
    editingBooking?.status,
    editingBooking?.workspace_event?.id,
    attributionEvent?.id,
  ]);

  useEffect(() => {
    if (!useCalendlySlots || !formData.date || !selectedEventTypeUri) {
      if (!useHubspotSlots) {
        setAvailableSlots([]);
        setSelectedSlot(null);
      }
      return;
    }

    let cancelled = false;
    setSlotsLoading(true);
    const startDate = formData.date;
    const endDate = addDaysToDateStr(formData.date, 6);

    void integrationsClient
      .tryGetCalendlyAvailableTimes(workspaceId, {
        event_type_uri: selectedEventTypeUri,
        start_date: startDate,
        end_date: endDate,
      })
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          setAvailableSlots([]);
          setSelectedSlot(null);
          if (isCalendlySchedulingLimitedError(result.error)) {
            markCalendlySchedulingLimited();
            toast.error(CALENDLY_LIMITED_TOAST, { duration: 8000 });
          } else if (isCalendlyEventTypeInactiveError(result.error)) {
            toast.error(
              "This meeting type is inactive in Calendly. Activate it in Calendly, run Sync Calendly, or choose another type.",
              { duration: 8000 },
            );
          } else {
            toast.error("Could not load Calendly availability");
          }
          return;
        }
        const slots = (
          Array.isArray(result.data?.slots) ? result.data.slots : []
        ).filter(isBookableCalendlySlot);
        setAvailableSlots(slots);
        setSelectedSlot(null);
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [useCalendlySlots, formData.date, selectedEventTypeUri, workspaceId, slotsRefreshKey]);

  useEffect(() => {
    if (!useHubspotSlots || !formData.date || !selectedHubspotPage?.slug) {
      if (!useCalendlySlots) {
        setAvailableSlots([]);
        setSelectedSlot(null);
        setHubspotDurations([]);
        setHubspotSlotsOffline(false);
      }
      return;
    }

    let cancelled = false;
    setSlotsLoading(true);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    void integrationsClient
      .tryGetHubSpotAvailableTimes(workspaceId, {
        slug: selectedHubspotPage.slug,
        start_date: formData.date,
        timezone,
      })
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          setAvailableSlots([]);
          setSelectedSlot(null);
          setHubspotDurations([]);
          setHubspotSlotsOffline(false);
          toast.error("Could not load HubSpot availability");
          return;
        }
        if (result.data?.error) {
          setAvailableSlots([]);
          setSelectedSlot(null);
          setHubspotDurations([]);
          setHubspotSlotsOffline(false);
          const raw = String(result.data.error);
          toast.error(
            raw.includes("optionalScopes") || raw.includes("scheduler.meetings")
              ? raw
              : "Could not load HubSpot availability",
          );
          return;
        }
        const durations = Array.isArray(result.data?.durations)
          ? (result.data.durations as HubSpotDuration[])
          : [];
        const slots = (
          Array.isArray(result.data?.slots) ? result.data.slots : []
        ) as CalendlySlot[];
        setHubspotDurations(durations);
        setHubspotSlotsOffline(Boolean(result.data?.offline));
        setAvailableSlots(slots);
        setSelectedSlot(null);
        setHubspotDurationMs((current) => {
          if (current && durations.some((item) => item.ms === current)) {
            return current;
          }
          return preferredHubspotDurationMs(durations);
        });
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    useHubspotSlots,
    useCalendlySlots,
    formData.date,
    selectedHubspotPage?.slug,
    workspaceId,
    slotsRefreshKey,
  ]);

  const slotsForSelectedDay = useMemo(() => {
    if (!formData.date) return availableSlots;
    const daySlots = availableSlots.filter((slot) => {
      const d = new Date(slot.start_time);
      const pad = (n: number) => String(n).padStart(2, "0");
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      return key === formData.date;
    });
    if (!useHubspotSlots || !hubspotDurationMs) return daySlots;
    return daySlots.filter(
      (slot) => !slot.duration_ms || slot.duration_ms === hubspotDurationMs,
    );
  }, [availableSlots, formData.date, useHubspotSlots, hubspotDurationMs]);

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  /** Chili Piper books the slot and creates the DemoBooking itself (book/confirm). */
  const submitChiliPiper = async () => {
    if (!hasEffectiveLead) {
      toast.error("Choose an existing lead to book with Chili Piper");
      return;
    }
    if (!cpRouting || !cpSelectedSlot) {
      toast.error(cpPersonId ? "Pick an open time" : "Pick a rep, then an open time");
      return;
    }
    try {
      setLoading(true);
      await chiliPiperClient.confirm(workspaceId, {
        route_id: cpRouting.route_id,
        start_time: cpSelectedSlot,
        event_name: formData.event_name,
        notes: formData.notes,
        workspace_event_id: selectedWorkspaceEventId || undefined,
      });
      toast.success(
        `Demo booked with ${cpPerson?.name || "Chili Piper"} for ${formatSlotLabel(cpSelectedSlot)}`,
      );
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error?.message || "Chili Piper could not book that time");
      // The slot may be gone or the routing used up: fetch fresh times.
      setCpRouting(null);
      setCpRoutingKey("");
      setCpSelectedSlot("");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (useChiliPiperSlots) {
      await submitChiliPiper();
      return;
    }

    let start_time: string | null = null;
    let end_time: string | null = null;

    if ((useCalendlySlots || useHubspotSlots) && selectedSlot?.start_time) {
      start_time = selectedSlot.start_time;
      if (selectedSlot.end_time) {
        end_time = selectedSlot.end_time;
      } else {
        const slotStart = new Date(selectedSlot.start_time);
        const durationMs = selectedSlot.duration_ms || 30 * 60 * 1000;
        end_time = new Date(slotStart.getTime() + durationMs).toISOString();
      }
    } else {
      start_time = localDateTimeToIso(formData.date, formData.startTime);
      end_time = localDateTimeToIso(formData.date, formData.endTime);
    }

    if (!start_time || !end_time) {
      if (useCalendlySlots) {
        if (!formData.date) {
          toast.error("Please select a date for the Calendly demo");
        } else if (!selectedEventTypeUri) {
          toast.error("Please select a Calendly meeting type");
        } else if (slotsForSelectedDay.length === 0) {
          toast.error(
            "No open Calendly slots for this day. Pick another date or activate the meeting type in Calendly.",
          );
        } else {
          toast.error("Please select a Calendly time slot");
        }
      } else if (useHubspotSlots) {
        if (!formData.date) {
          toast.error("Please select a date for the HubSpot demo");
        } else if (slotsForSelectedDay.length === 0) {
          toast.error(
            "No open HubSpot slots for this day. Pick another date or duration.",
          );
        } else {
          toast.error("Please select a HubSpot time slot");
        }
      } else {
        toast.error("Please select date, start time, and end time");
      }
      return;
    }
    if (new Date(end_time) <= new Date(start_time)) {
      toast.error("End must be after start");
      return;
    }

    if (useCalendlySlots && !selectedEventTypeUri) {
      toast.error("Please select a Calendly meeting type");
      return;
    }

    if (useCalendlyManualLink && !formData.meeting_link.trim()) {
      toast.error("Paste your Calendly scheduling link");
      return;
    }

    const leadName = hasEffectiveLead
      ? effectiveLead.display_name ||
      `${effectiveLead.first_name || ""} ${effectiveLead.last_name || ""}`.trim()
      : formData.lead_name.trim();
    const leadEmail = hasEffectiveLead
      ? effectiveLead.email || ""
      : formData.lead_email.trim();

    if (!isEdit && !selectedWorkspaceEventId) {
      toast.error(
        workspaceEvents.length === 0
          ? "Create an event first, then schedule the demo"
          : "Please select an event",
      );
      return;
    }

    if (!isEdit && (!leadName || !leadEmail)) {
      toast.error("Lead name and email are required");
      return;
    }

    if (!isEdit && formData.mode === "google_meet" && !assignToSelf) {
      if (!assignedMemberId) {
        toast.error("Please select a team member to assign this demo");
        return;
      }
    }

    if (!isEdit && formData.mode === "hubspot" && !hubspotConnected) {
      toast.error("Connect HubSpot in settings to create HubSpot meetings");
      return;
    }

    try {
      setLoading(true);

      let meetingLink = formData.meeting_link;
      let calendarEventId = "";
      let calendlyEventTypeUri = "";
      let calendlyEventUri = "";
      let calendlyInviteeUri = "";
      let calendarWebLink = "";
      let calendarProvider = "";
      let calendarSyncStatus = "";
      let calendarLastSyncedAt = "";

      // Check workspace overlap before creating external Meet/Teams events
      // so a 409 does not leave orphan calendar meetings.
      if (!isEdit && (useGoogleAutoMeet || useMicrosoftAutoTeams)) {
        const overlapResult = await apiClient.tryPost(
          `/v1/demo-bookings/check-overlap/`,
          {
            workspace_id: workspaceId,
            start_time,
            end_time,
            mode: formData.mode,
            source: "manual",
          },
        );
        if (!overlapResult.ok) {
          if (isDemoBookingOverlapError(overlapResult.error)) {
            toast.error(DEMO_OVERLAP_TOAST, { duration: 8000 });
            return;
          }
          throw overlapResult.error;
        }
      }

      if (!isEdit && useGoogleAutoMeet) {
        const demoTitle =
          formData.event_name?.trim() || `Demo: ${leadName}`;
        // Must use tryPost Result shape ({ ok, data|error }). createGoogleDemoEvent
        // returns the payload directly, so !result.ok is always true on success and
        // leaves an orphan Google Calendar event without a Pana demo booking.
        const gcalResult = await integrationsClient.tryCreateGoogleDemoEvent(
          workspaceId,
          {
            start_time,
            end_time,
            attendee_email: leadEmail,
            title: demoTitle,
            description: formData.notes || "",
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        );
        if (!gcalResult.ok) {
          toast.error(googleCalendarDemoErrorMessage(gcalResult.error), {
            duration: 10000,
          });
          return;
        }
        const gcal = gcalResult.data;
        meetingLink = gcal?.meeting_link || meetingLink;
        calendarEventId = gcal?.calendar_event_id || "";
        calendarWebLink = gcal?.html_link || "";
        calendarProvider = "google";
        calendarSyncStatus = "success";
        calendarLastSyncedAt = new Date().toISOString();
        if (!meetingLink) {
          toast.error(
            "Calendar event created but Meet link was not returned yet. Check Google Calendar.",
          );
        }
      }

      if (!isEdit && useMicrosoftAutoTeams) {
        const demoTitle =
          formData.event_name?.trim() || `Demo: ${leadName}`;
        const mscal = await integrationsClient.createMicrosoftDemoEvent(workspaceId, {
          start_time,
          end_time,
          attendee_email: leadEmail,
          title: demoTitle,
          description: formData.notes || "",
        });
        meetingLink = mscal?.meeting_link || meetingLink;
        calendarEventId = mscal?.calendar_event_id || "";
        calendarWebLink = mscal?.web_link || "";
        calendarProvider = "microsoft";
        calendarSyncStatus = "success";
        calendarLastSyncedAt = new Date().toISOString();
        if (!meetingLink) {
          toast.error(
            "Calendar event created but Teams link was not returned yet. Check Outlook Calendar.",
          );
        }
      }

      if (!isEdit && useCalendlySlots && selectedSlot) {
        const calResult = await integrationsClient.tryCreateCalendlyBooking(
          workspaceId,
          {
            event_type_uri: selectedEventTypeUri,
            start_time: selectedSlot.start_time,
            invitee_name: leadName,
            invitee_email: leadEmail,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        );
        if (!calResult.ok) {
          if (isCalendlySchedulingLimitedError(calResult.error)) {
            markCalendlySchedulingLimited();
            const et = bookableEventTypes.find(
              (item) => item.uri === selectedEventTypeUri,
            );
            if (et?.scheduling_url) {
              setFormData((prev) => ({
                ...prev,
                meeting_link: calendlyLinkWithUtm(et.scheduling_url),
              }));
            }
            toast.error(CALENDLY_LIMITED_TOAST, { duration: 8000 });
            return;
          }
          if (isCalendlySlotUnavailableError(calResult.error)) {
            refreshCalendlySlots();
            toast.error(CALENDLY_SLOT_TAKEN_TOAST, { duration: 8000 });
            return;
          }
          // If in-app programmatic booking fails for any reason (plan restriction, unknown API error, etc.),
          // gracefully fall back to scheduling link mode rather than throwing and blocking the demo creation.
          markCalendlySchedulingLimited();
          const fallbackEt = bookableEventTypes.find(
            (item) => item.uri === selectedEventTypeUri,
          );
          if (fallbackEt?.scheduling_url) {
            setFormData((prev) => ({
              ...prev,
              meeting_link: calendlyLinkWithUtm(fallbackEt.scheduling_url),
            }));
          }
          toast.error(
            "Calendly in-app booking unavailable. Switched to scheduling link mode — verify the link and click Schedule demo.",
            { duration: 8000 },
          );
          return;
        }
        const cal = calResult.data;
        meetingLink =
          cal?.meeting_url || cal?.booking_url || meetingLink;
        calendlyEventTypeUri = selectedEventTypeUri;
        calendlyEventUri = cal?.event_uri || "";
        calendlyInviteeUri = cal?.invitee_uri || "";
      }

      let bookingNotes = formData.notes;
      if (useCalendlyManualLink) {
        bookingNotes = appendCalendlyManualNote(bookingNotes);
        if (selectedEventTypeUri) {
          calendlyEventTypeUri = selectedEventTypeUri;
        }
      }

      if (isEdit && editingBooking?.id) {
        const updateRes = await apiClient.put(`/v1/demo-bookings/${editingBooking.id}/update/`, {
          workspace_id: workspaceId,
          event_name: formData.event_name,
          workspace_event_id: selectedWorkspaceEventId || null,
          start_time,
          end_time,
          mode: formData.mode,
          notes: bookingNotes,
          meeting_link: meetingLink,
          status: formData.status,
        });
        toast.success("Demo booking updated");
        if (
          Array.isArray(updateRes?.external_sync_warnings) &&
          updateRes.external_sync_warnings.length > 0
        ) {
          toast(
            `Saved locally, but external sync had issues: ${updateRes.external_sync_warnings.join("; ")}`,
            { duration: 10000 },
          );
        }
      } else {
        const payload: Record<string, unknown> = {
          workspace_id: workspaceId,
          event_name: formData.event_name,
          workspace_event_id: selectedWorkspaceEventId,
          start_time,
          end_time,
          mode: formData.mode,
          notes: bookingNotes,
          meeting_link: meetingLink,
          lead_name: leadName,
          lead_email: leadEmail,
          company: hasEffectiveLead
            ? effectiveLead.company || formData.company
            : formData.company,
          source:
            useCalendlySlots
              ? "calendly"
              : formData.mode === "chili_piper"
                ? "chili_piper"
                : "manual",
        };
        if (calendarEventId) {
          payload.calendar_event_id = calendarEventId;
        }
        if (calendarWebLink) {
          payload.calendar_web_link = calendarWebLink;
        }
        if (calendarProvider) {
          payload.calendar_provider = calendarProvider;
        }
        if (calendarSyncStatus) {
          payload.calendar_sync_status = calendarSyncStatus;
        }
        if (calendarLastSyncedAt) {
          payload.calendar_last_synced_at = calendarLastSyncedAt;
        }
        if (calendlyEventTypeUri) {
          payload.calendly_event_type_uri = calendlyEventTypeUri;
        }
        if (calendlyEventUri) {
          payload.calendly_event_uri = calendlyEventUri;
        }
        if (calendlyInviteeUri) {
          payload.calendly_invitee_uri = calendlyInviteeUri;
        }
        if (hasEffectiveLead) {
          payload.lead_id = effectiveLead.id;
          if (effectiveLead.person) {
            payload.person_id = effectiveLead.person;
          }
        }
        if (formData.mode === "google_meet" || formData.mode === "hubspot") {
          const repId =
            formData.mode === "hubspot" || assignToSelf
              ? currentUserId
              : assignedMemberId;
          if (repId) {
            payload.rep_id = repId;
          }
        }
        const createResult = await apiClient.tryPost(
          `/v1/demo-bookings/create/`,
          payload,
        );
        if (!createResult.ok) {
          if (isDemoBookingOverlapError(createResult.error)) {
            toast.error(DEMO_OVERLAP_TOAST, { duration: 8000 });
            return;
          }
          throw createResult.error;
        }
        toast.success(
          useCalendlySlots
            ? "Demo booked via Calendly"
            : useCalendlyManualLink
              ? "Demo created — share your Calendly link with the lead"
              : useGoogleAutoMeet
                ? "Demo booked with Google Meet"
                : useMicrosoftAutoTeams
                  ? "Demo booked with Microsoft Calendar"
                  : formData.mode === "hubspot"
                    ? "Demo logged in HubSpot"
                    : formData.mode === "chili_piper"
                      ? "Demo booked with Chili Piper"
                      : "Demo booking created successfully",
        );
      }
      onSuccess();
      onClose();
    } catch (error) {
      if (isCalendlySchedulingLimitedError(error)) {
        markCalendlySchedulingLimited();
        toast.error(CALENDLY_LIMITED_TOAST, { duration: 8000 });
        return;
      }
      if (isCalendlySlotUnavailableError(error)) {
        refreshCalendlySlots();
        toast.error(CALENDLY_SLOT_TAKEN_TOAST, { duration: 8000 });
        return;
      }
      if (isDemoBookingOverlapError(error)) {
        toast.error(DEMO_OVERLAP_TOAST, { duration: 8000 });
        return;
      }
      if (isGoogleCalendarDemoError(error)) {
        toast.error(googleCalendarDemoErrorMessage(error), { duration: 10000 });
        return;
      }
      const errObj = error as {
        message?: string;
        details?: { code?: string; error?: string };
      };
      const message =
        errObj.details?.error ||
        errObj.message ||
        (isEdit ? "Failed to update demo" : "Failed to schedule demo");
      if (
        errObj.details?.code === "migration_required" ||
        message.includes("python manage.py migrate")
      ) {
        toast.error(
          "Database update required. Run: cd backend && python manage.py migrate leads",
          { duration: 10000 },
        );
      } else if (message.startsWith("Request failed")) {
        toast.error(
          "Could not save the demo booking. Check the server logs or run database migrations.",
        );
      } else {
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  };

  const leadLabel = hasLinkedLead
    ? lead.display_name ||
    [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
    "this lead"
    : "a new contact";

  const showManualWhenSection =
    !useCalendlySlots &&
    !(useHubspotSlots && !hubspotSlotsOffline) &&
    !useChiliPiperSlots;
  const showManualMeetingLink =
    demoModeNeedsMeetingLink(formData.mode) &&
    !useGoogleAutoMeet &&
    !useMicrosoftAutoTeams &&
    !(useCalendlySlots && calendlyConnected) &&
    !useChiliPiperSlots;

  const demoModeOptions = useMemo(
    () =>
      DEMO_MEETING_MODES.filter((option) => {
        if (isIndividualPlan) {
          return option.value === "google_meet" || option.value === "in_person";
        }
        return option.value !== "hubspot" || hubspotConnected;
      }),
    [hubspotConnected, isIndividualPlan],
  );

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        className="fixed inset-y-0 right-0 left-auto top-0 flex h-full max-h-[100dvh] w-full max-w-[480px] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-l border-gray-200 bg-white p-0 shadow-2xl data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-top-0 data-[state=open]:slide-in-from-top-0 data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100"
        onInteractOutside={(event) => {
          if (isNestedPickerTarget(event.target)) {
            event.preventDefault();
          }
        }}
      >
        <div className="shrink-0 border-b border-gray-200 px-6 pb-4 pt-5">
          <DialogHeader className="space-y-0.5 text-left">
            <DialogTitle className="text-base font-semibold text-gray-900">
              {isEdit ? "Edit demo" : "Schedule demo"}
            </DialogTitle>
            {hasLinkedLead && !isEdit ? (
              <DialogDescription className="text-sm text-gray-500">
                {leadLabel}
              </DialogDescription>
            ) : null}
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {!hasLinkedLead && !isEdit && (
              <DemoLeadPicker
                workspaceId={workspaceId}
                leadName={formData.lead_name}
                leadEmail={formData.lead_email}
                company={formData.company}
                selectedLeadId={selectedLead?.id}
                onChange={({ lead_name, lead_email, company }) =>
                  setFormData((prev) => ({
                    ...prev,
                    lead_name,
                    lead_email,
                    company,
                  }))
                }
                onSelectLead={setSelectedLead}
              />
            )}

            <div className="space-y-2">
              <FieldLabel htmlFor="demo-event-name">Session title</FieldLabel>
              <Input
                id="demo-event-name"
                value={formData.event_name}
                onChange={(e) =>
                  setFormData({ ...formData, event_name: e.target.value })
                }
                placeholder="Product overview"
                className="h-10 border-gray-200"
              />
            </div>

            <div className="space-y-2">
              <FieldLabel htmlFor="demo-workspace-event">Event</FieldLabel>
              <Select
                value={
                  selectedWorkspaceEventId || (isEdit ? "__none" : undefined)
                }
                onValueChange={(value) =>
                  setSelectedWorkspaceEventId(value === "__none" ? "" : value)
                }
                disabled={workspaceEventsLoading}
              >
                <SelectTrigger id="demo-workspace-event" className="h-10 border-gray-200">
                  <SelectValue
                    placeholder={
                      workspaceEventsLoading
                        ? "Loading events…"
                        : workspaceEvents.length === 0
                          ? "No events in this workspace"
                          : "Select event"
                    }
                  />
                </SelectTrigger>
                <SelectContent position="popper" className="z-[100]">
                  {isEdit ? (
                    <SelectItem value="__none">No event</SelectItem>
                  ) : null}
                  {workspaceEvents.map((ev) => (
                    <SelectItem key={ev.id} value={String(ev.id)}>
                      {ev.name || "Untitled event"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <FieldLabel>Meeting mode</FieldLabel>
              <Select
                value={formData.mode}
                onValueChange={(v) => {
                  if (v !== "hubspot") {
                    setSelectedHubspotPageId("");
                    setHubspotPageSearch("");
                  }
                  setFormData({
                    ...formData,
                    mode: v,
                    ...(v === "in_person" ? { meeting_link: "" } : {}),
                  });
                }}
              >
                <SelectTrigger className="h-10 border-gray-200">
                  <SelectValue placeholder="Select mode" />
                </SelectTrigger>
                <SelectContent position="popper" className="z-[100]">
                  {demoModeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {formData.mode === "hubspot" && hubspotConnected && !isEdit && (
              <div className="space-y-2">
                <FieldLabel htmlFor="hubspot-page-search">
                  Scheduling page
                </FieldLabel>
                <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                  <div className="border-b border-gray-100 p-2">
                    <div className="relative">
                      <HiOutlineMagnifyingGlass
                        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                        aria-hidden
                      />
                      <Input
                        id="hubspot-page-search"
                        value={hubspotPageSearch}
                        onChange={(e) => setHubspotPageSearch(e.target.value)}
                        placeholder="Search meeting names"
                        className="h-9 border-gray-200 bg-white pl-8"
                      />
                    </div>
                  </div>
                  {hubspotPagesLoading ? (
                    <p className="px-3 py-6 text-center text-sm text-gray-500">
                      Loading HubSpot scheduling pages…
                    </p>
                  ) : hubspotPagesError ? (
                    <p className="px-3 py-6 text-center text-sm text-gray-500">
                      {hubspotPagesError}
                    </p>
                  ) : hubspotPages.length === 0 ? (
                    <p className="px-3 py-6 text-center text-sm text-gray-500">
                      No HubSpot scheduling pages found. If pages exist in
                      HubSpot Meetings, reconnect HubSpot so Pana can read
                      them.
                    </p>
                  ) : filteredHubspotPages.length === 0 ? (
                    <p className="px-3 py-6 text-center text-sm text-gray-500">
                      No scheduling pages match that search.
                    </p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="sticky top-0 bg-gray-50 text-xs font-medium text-gray-500">
                          <tr>
                            <th className="px-3 py-2 font-medium">
                              Meeting name
                            </th>
                            <th className="hidden px-3 py-2 font-medium sm:table-cell">
                              Organizer
                            </th>
                            <th className="px-3 py-2 font-medium">Type</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredHubspotPages.map((page) => {
                            const selected = page.id === selectedHubspotPageId;
                            return (
                              <tr
                                key={page.id}
                                role="button"
                                tabIndex={0}
                                aria-pressed={selected}
                                className={cn(
                                  "cursor-pointer border-t border-gray-100",
                                  selected
                                    ? "bg-orange-50"
                                    : "hover:bg-gray-50",
                                )}
                                onClick={() => applyHubspotSchedulingPage(page)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    applyHubspotSchedulingPage(page);
                                  }
                                }}
                              >
                                <td className="px-3 py-2.5 align-top">
                                  <div className="font-medium text-gray-900">
                                    {page.name || "Untitled meeting"}
                                    {page.default_link ? (
                                      <span className="ml-1.5 text-xs font-normal text-gray-500">
                                        (default)
                                      </span>
                                    ) : null}
                                  </div>
                                  {page.slug ? (
                                    <div className="mt-0.5 truncate text-xs text-gray-500">
                                      {page.slug}
                                    </div>
                                  ) : null}
                                </td>
                                <td className="hidden px-3 py-2.5 align-top text-gray-600 sm:table-cell">
                                  {page.organizer_name || "—"}
                                </td>
                                <td className="px-3 py-2.5 align-top text-gray-600">
                                  {hubspotPageTypeLabel(page)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                {useHubspotSlots ? (
                  <div className="space-y-3 border-t border-gray-100 pt-3">
                    <div className="space-y-2">
                      <FieldLabel htmlFor="demo-date-hubspot">Date</FieldLabel>
                      <DatePicker
                        id="demo-date-hubspot"
                        value={formData.date}
                        onChange={(value) =>
                          setFormData({ ...formData, date: value })
                        }
                        placeholder="Select date"
                        variant="form"
                        popoverModal={false}
                        className="h-10 border-gray-200 bg-white"
                      />
                    </div>
                    {hubspotDurations.length > 1 ? (
                      <div className="space-y-2">
                        <FieldLabel>Duration</FieldLabel>
                        <div className="flex flex-wrap gap-1.5">
                          {hubspotDurations.map((duration) => {
                            const active = duration.ms === hubspotDurationMs;
                            return (
                              <button
                                key={duration.ms}
                                type="button"
                                onClick={() => {
                                  setHubspotDurationMs(duration.ms);
                                  setSelectedSlot(null);
                                }}
                                className={cn(
                                  "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                                  active
                                    ? "border-gray-300 bg-gray-100 text-gray-900"
                                    : "border-gray-200 bg-white text-gray-600 hover:border-gray-300",
                                )}
                              >
                                {duration.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    <div className="space-y-2">
                      <FieldLabel>Available slots</FieldLabel>
                      {slotsLoading ? (
                        <p className="text-sm text-gray-500">Loading slots…</p>
                      ) : hubspotSlotsOffline ? (
                        <p className="text-sm text-gray-500">
                          HubSpot couldn&apos;t read this calendar. Enter a time
                          below, or check the connected calendar in HubSpot.
                        </p>
                      ) : slotsForSelectedDay.length === 0 ? (
                        <p className="text-sm text-gray-500">
                          No open slots for this day. Try another date
                          {hubspotDurations.length > 1 ? " or duration" : ""}.
                        </p>
                      ) : (
                        <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
                          {slotsForSelectedDay.map((slot) => {
                            const active =
                              selectedSlot?.start_time === slot.start_time &&
                              selectedSlot?.duration_ms === slot.duration_ms;
                            return (
                              <button
                                key={`${slot.start_time}-${slot.duration_ms || ""}`}
                                type="button"
                                onClick={() => setSelectedSlot(slot)}
                                className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                                  active
                                    ? "border-gray-300 bg-gray-100 text-gray-900"
                                    : "border-gray-200 bg-white hover:border-gray-300"
                                }`}
                              >
                                {formatSlotLabel(slot.start_time)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {useChiliPiperSlots && (
              <div className="space-y-4">
                {!hasEffectiveLead ? (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    Choose an existing lead at the top first — Chili Piper books a
                    lead, not a typed-in contact.
                  </p>
                ) : null}

                <div className="space-y-2">
                  <FieldLabel>Router</FieldLabel>
                  <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                    {cpRoutersLoading ? (
                      <p className="px-3 py-6 text-center text-sm text-gray-500">
                        Loading Chili Piper routers…
                      </p>
                    ) : cpRoutersError ? (
                      <p className="px-3 py-6 text-center text-sm text-gray-500">
                        Could not load Chili Piper routers.
                      </p>
                    ) : cpRouters.length === 0 ? (
                      <p className="px-3 py-6 text-center text-sm text-gray-500">
                        No active Concierge routers. Create one in Chili Piper,
                        then refresh routers in settings.
                      </p>
                    ) : (
                      <div className="max-h-44 overflow-y-auto">
                        {cpRouters.map((router) => {
                          const selected = router.slug === cpRouterSlug;
                          return (
                            <button
                              key={router.slug}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => selectCpRouter(router.slug)}
                              className={cn(
                                "block w-full border-t border-gray-100 px-3 py-2.5 text-left text-sm first:border-t-0",
                                selected ? "bg-orange-50" : "hover:bg-gray-50",
                              )}
                            >
                              <span className="font-medium text-gray-900">
                                {router.name}
                              </span>
                              {router.slug === cpDefaultRouterSlug ? (
                                <span className="ml-1.5 text-xs text-gray-500">
                                  (default)
                                </span>
                              ) : null}
                              <span className="mt-0.5 block truncate text-xs text-gray-500">
                                {router.slug}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {cpRouterSlug ? (
                  <div className="space-y-2">
                    <FieldLabel>People in this router</FieldLabel>
                    {cpPeopleLoading ? (
                      <p className="text-sm text-gray-500">Loading reps…</p>
                    ) : cpPeopleError ? (
                      <p className="text-sm text-gray-500">
                        {(cpPeopleError as { message?: string })?.message ||
                          "Could not load the reps on this router."}
                      </p>
                    ) : cpPeople.length === 0 ? (
                      <p className="text-sm text-gray-500">
                        No reps found on this router.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {cpPeople.map((person) => {
                          const active = person.user_id === cpPersonId;
                          return (
                            <button
                              key={person.user_id}
                              type="button"
                              disabled={!person.bookable}
                              title={
                                person.bookable
                                  ? undefined
                                  : "This rep has no booking link in Chili Piper"
                              }
                              onClick={() => selectCpPerson(person.user_id)}
                              className={cn(
                                "rounded-md border px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                active
                                  ? "border-gray-300 bg-gray-100 font-medium text-gray-900"
                                  : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                              )}
                            >
                              {person.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {cpPeopleResult?.notes?.map((note) => (
                      <p key={note} className="text-xs text-gray-500">
                        {note}
                      </p>
                    ))}
                  </div>
                ) : null}

                {cpMissingFields.length > 0 ? (
                  <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                    <p className="text-xs text-amber-800">
                      This router requires fields the lead doesn&apos;t have. Fill
                      them in for this booking:
                    </p>
                    {cpMissingFields.map((field) => (
                      <div key={field.reference} className="space-y-1">
                        <FieldLabel htmlFor={`cp-field-${field.reference}`}>
                          {field.label}
                        </FieldLabel>
                        <Input
                          id={`cp-field-${field.reference}`}
                          value={cpOverrides[field.reference] ?? ""}
                          onChange={(e) =>
                            setCpOverrides((prev) => ({
                              ...prev,
                              [field.reference]: e.target.value,
                            }))
                          }
                          className="h-9 bg-white"
                        />
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCpRetryKey((key) => key + 1)}
                    >
                      Find times again
                    </Button>
                  </div>
                ) : null}

                {cpPersonId ? (
                  <div className="space-y-3 border-t border-gray-100 pt-3">
                    <div className="space-y-2">
                      <FieldLabel htmlFor="demo-date-chili-piper">Date</FieldLabel>
                      <DatePicker
                        id="demo-date-chili-piper"
                        value={formData.date}
                        onChange={(value) => {
                          setCpSelectedSlot("");
                          setFormData({ ...formData, date: value });
                        }}
                        placeholder="Select date"
                        variant="form"
                        popoverModal={false}
                        className="h-10 border-gray-200 bg-white"
                      />
                    </div>
                    <div className="space-y-2">
                      <FieldLabel>
                        {cpPerson ? `${cpPerson.name}'s open times` : "Open times"}
                      </FieldLabel>
                      {!hasEffectiveLead ? (
                        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                          Pick a lead at the top of this form (choose one from the
                          suggestions) to see {cpPerson ? `${cpPerson.name}'s` : "the"}{" "}
                          open times.
                        </p>
                      ) : cpRoutingLoading ? (
                        <p className="text-sm text-gray-500">Finding times…</p>
                      ) : !cpRouting ? (
                        <p className="text-sm text-gray-500">
                          No times loaded yet.
                        </p>
                      ) : !cpRouting.scheduling_allowed ? (
                        <p className="text-sm text-gray-500">
                          This router doesn&apos;t allow booking on the lead&apos;s
                          behalf. Use the Chili Piper button on the Demos tab to
                          send a booking link instead.
                        </p>
                      ) : cpSlotsForDay.length === 0 ? (
                        <div className="space-y-2">
                          <p className="text-sm text-gray-500">
                            No open times for this day.
                          </p>
                          {cpNextOpenSlot ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  date: localDateKey(cpNextOpenSlot),
                                })
                              }
                            >
                              Next open day:{" "}
                              {new Date(cpNextOpenSlot).toLocaleDateString(undefined, {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                              })}
                            </Button>
                          ) : (
                            <p className="text-sm text-gray-500">
                              Nothing open in the next {CHILI_PIPER_WINDOW_DAYS} days —
                              try a later date.
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
                          {cpSlotsForDay.map((slot) => {
                            const active = cpSelectedSlot === slot;
                            return (
                              <button
                                key={slot}
                                type="button"
                                onClick={() => setCpSelectedSlot(slot)}
                                className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                                  active
                                    ? "border-gray-300 bg-gray-100 text-gray-900"
                                    : "border-gray-200 bg-white hover:border-gray-300"
                                }`}
                              >
                                {formatSlotLabel(slot)}
                                {cpRouting.duration ? (
                                  <span className="ml-1.5 text-xs text-gray-500">
                                    · {cpRouting.duration}
                                  </span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {formData.mode === "google_meet" && !isEdit && !isIndividualPlan && (
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    id="demo-assign-to-self"
                    checked={assignToSelf}
                    onCheckedChange={(checked) => {
                      const next = checked === true;
                      setAssignToSelf(next);
                      if (next) setAssignedMemberId("");
                    }}
                  />
                  <Label
                    htmlFor="demo-assign-to-self"
                    className="cursor-pointer text-sm font-normal text-gray-700"
                  >
                    Assign to yourself
                  </Label>
                </div>
                {!assignToSelf && (
                  <div className="space-y-2">
                    <FieldLabel>Assign to</FieldLabel>
                    <Select
                      value={assignedMemberId || undefined}
                      onValueChange={setAssignedMemberId}
                    >
                      <SelectTrigger className="h-10 border-gray-200">
                        <SelectValue placeholder="Select team member" />
                      </SelectTrigger>
                      <SelectContent position="popper" className="z-[100]">
                        {assignableMembers.map((member) => (
                          <SelectItem
                            key={member.user}
                            value={String(member.user)}
                          >
                            {memberLabel(member)}
                            {member.user_email
                              ? ` (${member.user_email})`
                              : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {assignableMembers.length === 0 ? (
                      <p className="text-xs text-gray-500">
                        No other workspace members available.
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            {useCalendlyManualLink && (
              <div className="space-y-3">
                <IntegrationHint icon={HiOutlineLink}>
                  Paste your Calendly link below. The demo syncs when the lead
                  confirms.
                </IntegrationHint>
                {bookableEventTypes.length > 0 && (
                  <div className="space-y-2">
                    <FieldLabel>Meeting type</FieldLabel>
                    <Select
                      value={selectedEventTypeUri}
                      onValueChange={handleCalendlyEventTypeChange}
                    >
                      <SelectTrigger className="h-10 border-gray-200 bg-white">
                        <SelectValue placeholder="Fill link from event type" />
                      </SelectTrigger>
                      <SelectContent position="popper" className="z-[100]">
                        {bookableEventTypes.map((et) => (
                          <SelectItem key={et.uri} value={et.uri}>
                            {et.name || et.slug || "Event type"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}

            {useCalendlySlots && (
              <div className="space-y-3 border-t border-gray-100 pt-4">
                <FieldLabel>Calendly</FieldLabel>
                {bookableEventTypes.length === 0 ? (
                  <p className="text-sm text-gray-500">
                    No active Calendly meeting types with a scheduling link. Run{" "}
                    <strong>Sync Calendly</strong> or activate a meeting type in
                    Calendly.
                  </p>
                ) : (
                  <>
                    <div className="space-y-2">
                      <FieldLabel>Meeting type</FieldLabel>
                      <Select
                        value={selectedEventTypeUri}
                        onValueChange={handleCalendlyEventTypeChange}
                      >
                        <SelectTrigger className="h-10 border-gray-200 bg-white">
                          <SelectValue placeholder="Select event type" />
                        </SelectTrigger>
                        <SelectContent position="popper" className="z-[100]">
                          {bookableEventTypes.map((et) => (
                            <SelectItem key={et.uri} value={et.uri}>
                              {et.name || et.slug || "Event type"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <FieldLabel htmlFor="demo-date-cal">Date</FieldLabel>
                      <DatePicker
                        id="demo-date-cal"
                        value={formData.date}
                        onChange={(value) =>
                          setFormData({ ...formData, date: value })
                        }
                        placeholder="Select date"
                        variant="form"
                        popoverModal={false}
                        className="h-10 border-gray-200 bg-white"
                      />
                    </div>
                    {formData.date && selectedEventTypeUri && (
                      <div className="space-y-2">
                        <FieldLabel>Available slots</FieldLabel>
                        {slotsLoading ? (
                          <p className="text-sm text-gray-500">Loading slots…</p>
                        ) : slotsForSelectedDay.length === 0 ? (
                          <p className="text-sm text-gray-500">
                            No open slots for this day. Try another date or confirm
                            the meeting type is active in Calendly.
                          </p>
                        ) : (
                          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
                            {slotsForSelectedDay.map((slot) => {
                              const active =
                                selectedSlot?.start_time === slot.start_time;
                              return (
                                <button
                                  key={slot.start_time}
                                  type="button"
                                  onClick={() => setSelectedSlot(slot)}
                                  className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${active
                                    ? "border-gray-300 bg-gray-100 text-gray-900"
                                    : "border-gray-200 bg-white hover:border-gray-300"
                                    }`}
                                >
                                  {formatSlotLabel(slot.start_time)}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {formData.mode === "calendly" && !calendlyConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineLink}>
                Calendly isn&apos;t connected.{" "}
                <SettingsLink href={integrationsHref}>
                  Connect in settings
                </SettingsLink>
                <span className="text-gray-400">
                  {" "}
                  · or enter date, time, and link manually
                </span>
              </IntegrationHint>
            )}

            {formData.mode === "google_meet" && gcalConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineCheckCircle}>
                A Google Calendar event with Meet link will be created
                automatically.
              </IntegrationHint>
            )}

            {formData.mode === "google_meet" && !gcalConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineCalendarDays}>
                Google Calendar isn&apos;t connected.{" "}
                <SettingsLink href={integrationsHref}>
                  Connect in settings
                </SettingsLink>
                <span className="text-gray-400">
                  {" "}
                  · or paste a Meet link below
                </span>
              </IntegrationHint>
            )}

            {formData.mode === "hubspot" && hubspotConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineCheckCircle}>
                {useHubspotSlots
                  ? "Pick an open HubSpot slot. Saving creates the demo and a CRM meeting."
                  : "Uses the selected HubSpot scheduling page. A CRM meeting is created in HubSpot on save."}
              </IntegrationHint>
            )}

            {formData.mode === "hubspot" && !hubspotConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineLink}>
                HubSpot isn&apos;t connected.{" "}
                <SettingsLink href={integrationsHref}>
                  Connect in settings
                </SettingsLink>
              </IntegrationHint>
            )}

            {hubspotConnected &&
              !isEdit &&
              formData.mode !== "hubspot" &&
              formData.mode !== "calendly" &&
              formData.mode !== "chili_piper" && (
                <IntegrationHint icon={HiOutlineCheckCircle}>
                  This demo will also be logged in HubSpot when saved.
                </IntegrationHint>
              )}
            {formData.mode === "chili_piper" && !chiliPiperConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineLink}>
                Chili Piper isn&apos;t connected.{" "}
                <SettingsLink href={integrationsHref}>
                  Connect in settings
                </SettingsLink>
                <span className="text-gray-400">
                  {" "}
                  · or enter date, time, and link manually
                </span>
              </IntegrationHint>
            )}
            {formData.mode === "microsoft_teams" && mscalConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineCheckCircle}>
                A Microsoft Calendar event with Teams link will be created
                automatically.
              </IntegrationHint>
            )}

            {formData.mode === "microsoft_teams" && !mscalConnected && !isEdit && (
              <IntegrationHint icon={HiOutlineCalendarDays}>
                Microsoft Calendar isn&apos;t connected.{" "}
                <SettingsLink href={integrationsHref}>
                  Connect in settings
                </SettingsLink>
                <span className="text-gray-400">
                  {" "}
                  · or paste a Teams/meeting link below
                </span>
              </IntegrationHint>
            )}

            {showManualWhenSection && (
              <div className="border-t border-gray-100 pt-4">
                <DemoDateTimeFields
                  date={formData.date}
                  startTime={formData.startTime}
                  endTime={formData.endTime}
                  onDateChange={(value) =>
                    setFormData({ ...formData, date: value })
                  }
                  onStartTimeChange={(value) =>
                    setFormData({ ...formData, startTime: value })
                  }
                  onEndTimeChange={(value) =>
                    setFormData({ ...formData, endTime: value })
                  }
                  inModal
                />
              </div>
            )}

            {isEdit && (
              <div className="space-y-2">
                <FieldLabel>Status</FieldLabel>
                <Select
                  value={formData.status}
                  onValueChange={(v) =>
                    setFormData({ ...formData, status: v })
                  }
                >
                  <SelectTrigger className="h-10 border-gray-200">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="z-[100]">
                    {DEMO_STATUS_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {showManualMeetingLink && (
              <div className="space-y-2">
                <FieldLabel htmlFor="meeting_link">
                  {useCalendlyManualLink ? "Calendly link" : "Meeting link"}
                </FieldLabel>
                <Input
                  id="meeting_link"
                  value={formData.meeting_link}
                  onChange={(e) =>
                    setFormData({ ...formData, meeting_link: e.target.value })
                  }
                  placeholder={
                    formData.mode === "calendly"
                      ? "https://calendly.com/..."
                      : formData.mode === "microsoft_teams"
                        ? "https://teams.live.com/..."
                        : "https://meet.google.com/..."
                  }
                  className="h-10 border-gray-200"
                  required={useCalendlyManualLink}
                />
              </div>
            )}

            <div className="space-y-2">
              <FieldLabel htmlFor="notes">Notes</FieldLabel>
              <Textarea
                id="notes"
                value={formData.notes}
                onChange={(e) =>
                  setFormData({ ...formData, notes: e.target.value })
                }
                placeholder="Optional context for your team"
                className="min-h-[88px] resize-none border-gray-200"
              />
            </div>
          </div>

          <div className="shrink-0 border-t border-gray-200 bg-white px-6 py-4">
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={onClose}
                className="border-gray-200"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? (
                  <>
                    <ButtonLoader className="mr-2" />
                    {isEdit ? "Saving…" : "Scheduling…"}
                  </>
                ) : isEdit ? (
                  "Save"
                ) : (
                  "Schedule demo"
                )}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
