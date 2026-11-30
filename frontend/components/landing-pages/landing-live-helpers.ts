import { useEffect, useMemo, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

/**
 * Public landing pages render on the server and again in the browser, so dates must not
 * depend on either machine's locale or React reports a hydration mismatch.
 */
export const LANDING_LOCALE = "en-US";

export type LiveLandingPayload = {
  event: Record<string, unknown> | null;
  /** When true, section copy in the canvas prefers saved props over live event fields. */
  preferSavedCopy?: boolean;
  formsById: Record<string, unknown>;
  branding?: Record<string, unknown>;
  shareUrl?: string;
  onCopyShare?: () => void;
  copiedShare?: boolean;
  formSubmitting?: boolean;
  formSubmitted?: boolean;
  attendeePass?: import("@/lib/attendeePass").AttendeePassInfo | null;
  /** Bumped after new-tab redirect submit to remount and clear a form. */
  formRenderKeys?: Record<string, number>;
  formError?: string | null;
  onFormSubmit?: (formId: string, data: Record<string, unknown>) => void;
  /** Workspace branding logo from settings (when not on public event payload). */
  workspaceLogoUrl?: string;
  /** True on the published page (share app); false in editor previews. */
  isPublic?: boolean;
};

export function formatPublicEventDate(dateString: unknown): string {
  if (!dateString) return "";
  const d = new Date(String(dateString));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(LANDING_LOCALE, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function formatPublicEventTime(value: unknown): string {
  const raw = value == null ? "" : String(value).trim();
  if (!raw) return "";
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(raw)) {
    const [h, m] = raw.split(":");
    const d = new Date();
    d.setHours(Number(h), Number(m), 0, 0);
    return d.toLocaleTimeString(LANDING_LOCALE, { hour: "numeric", minute: "2-digit" });
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleTimeString(LANDING_LOCALE, { hour: "numeric", minute: "2-digit" });
}

export function formatPublicEventTimeRange(
  ev: Record<string, unknown> | null | undefined,
): string {
  if (!ev) return "";
  const start = formatPublicEventTime(ev.start_time);
  const end = formatPublicEventTime(ev.end_time);
  if (start && end) return `${start} – ${end}`;
  return start || end;
}

export function collectLandingFormIds(
  sections: Array<{ type?: string; props?: Record<string, unknown> }>,
  fallbackFormId?: string | null,
): string[] {
  const ids = new Set<string>();
  const formSectionTypes = new Set([
    "registration",
    "contact",
    "attendees",
    "book_demo",
    "meeting_booking",
  ]);
  for (const sec of sections) {
    if (sec.type && formSectionTypes.has(sec.type)) {
      const fid = sec.props?.form_id;
      if (fid) ids.add(String(fid));
    }
  }
  if (fallbackFormId) ids.add(String(fallbackFormId));
  return [...ids];
}

async function fetchPublicForms(
  formIds: string[],
  registrationForm?: unknown,
): Promise<Record<string, unknown>> {
  const next: Record<string, unknown> = {};
  for (const fid of formIds) {
    if (
      registrationForm &&
      typeof registrationForm === "object" &&
      String((registrationForm as { id?: string }).id) === String(fid)
    ) {
      next[String(fid)] = registrationForm;
    }
  }
  await Promise.all(
    formIds.map(async (fid) => {
      if (next[fid]) return;
      try {
        const res = await fetch(`${API_URL}/public/forms/${fid}/`);
        if (res.ok) next[fid] = await res.json();
      } catch {
        /* ignore */
      }
    }),
  );
  return next;
}

function normalizeAuthEventForPreview(
  authEvent: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!authEvent || typeof authEvent !== "object") return null;
  const lp =
    authEvent.landing_page && typeof authEvent.landing_page === "object"
      ? (authEvent.landing_page as Record<string, unknown>)
      : {};
  return {
    ...authEvent,
    landing_enabled: lp.enabled === true,
    landing_welcome_message: lp.welcome_message || "",
    landing_show_attendee_list: lp.show_attendee_list !== false,
    landing_show_view_count: lp.show_view_count !== false,
  };
}

/** Live data for editor canvas — matches public /e/{id} preview. */
export function useLandingEditorLivePreview({
  eventId,
  authEvent,
  sections,
  branding,
  workspaceLogoUrl,
  enabled = true,
}: {
  eventId?: string;
  authEvent?: Record<string, unknown> | null;
  sections: Array<{ type?: string; props?: Record<string, unknown> }>;
  branding?: Record<string, unknown>;
  workspaceLogoUrl?: string;
  enabled?: boolean;
}): LiveLandingPayload | null {
  const [publicEvent, setPublicEvent] = useState<Record<string, unknown> | null>(
    null,
  );
  const [formsById, setFormsById] = useState<Record<string, unknown>>({});

  const fallbackFormId =
    (publicEvent?.registration_form as { id?: string } | undefined)?.id ||
    (authEvent?.landing_page as { registration_form_id?: string } | undefined)
      ?.registration_form_id ||
    null;

  const formIds = useMemo(
    () => collectLandingFormIds(sections, fallbackFormId),
    [sections, fallbackFormId],
  );

  useEffect(() => {
    if (!enabled || !eventId) {
      setPublicEvent(null);
      return;
    }
    let cancelled = false;
    fetch(`${API_URL}/public/events/${eventId}/?prefetch=1`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setPublicEvent(data && typeof data === "object" ? data : null);
      })
      .catch(() => {
        if (!cancelled) setPublicEvent(null);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, eventId]);

  useEffect(() => {
    if (!enabled || !formIds.length) {
      setFormsById({});
      return;
    }
    let cancelled = false;
    const regForm =
      publicEvent?.registration_form || authEvent?.registration_form || null;
    void fetchPublicForms(formIds, regForm).then((next) => {
      if (!cancelled) setFormsById(next);
    });
    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    formIds.join(","),
    publicEvent?.registration_form,
    authEvent?.registration_form,
  ]);

  const event =
    publicEvent ||
    normalizeAuthEventForPreview(authEvent) ||
    (formIds.length ? {} : null);

  const workspaceLogo = str(workspaceLogoUrl);

  if (!enabled) return null;

  if (!event && workspaceLogo) {
    return {
      event: null,
      formsById,
      branding,
      workspaceLogoUrl: workspaceLogo,
      preferSavedCopy: true,
      formSubmitting: false,
      formSubmitted: false,
      formError: null,
    };
  }

  if (!event) return null;

  const hasForms = Object.keys(formsById).length > 0;
  const hasEventFields = Boolean(publicEvent || authEvent);
  if (!hasForms && !hasEventFields) return null;

  return {
    event,
    formsById,
    branding,
    workspaceLogoUrl: str(workspaceLogoUrl) || undefined,
    /** Inspector copy wins so heading, body, and image edits show on the canvas. */
    preferSavedCopy: true,
    formSubmitting: false,
    formSubmitted: false,
    formError: null,
  };
}

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** Built-in template sample headlines — still in the document until the editor saves event copy. */
const BUILTIN_TEMPLATE_HERO_HEADLINES = new Set([
  "Accelerate pipeline at every booth conversation",
  "Booth #B12",
  "Join Mathi Ganesh at SaaSBOOMi 2027",
  "Introducing Event Campaign Hub",
  "Get a chance to Win iPhone or iPad!",
  "SaaSBOOMi 2027",
  "CIO Leaders Dinner",
  "Master Event ROI",
  "Chennai SaaS Meetup",
  "An experience worth showing up for",
]);

function isTemplateHeroHeadline(value: unknown): boolean {
  const headline = str(value);
  return headline.length > 0 && BUILTIN_TEMPLATE_HERO_HEADLINES.has(headline);
}

/** Saved heading. The event name replaces only an original sample headline. A cleared heading stays blank. */
export function landingHeadingText(saved: unknown, eventName: unknown): string {
  const text = str(saved);
  if (!text) return "";
  if (isTemplateHeroHeadline(text)) {
    const name = str(eventName);
    if (name) return name;
  }
  return text;
}

/** Saved description or body. A cleared field stays blank and is not filled from the event. */
export function landingBodyText(saved: unknown): string {
  return str(saved);
}

/**
 * When an event landing still has template sample copy, put the event's name,
 * description, and cover into the working schema so the inspector matches the
 * canvas and those fields are editable.
 */
export function seedEventCopyIntoLandingSchema(
  schema: Record<string, unknown> | null | undefined,
  event: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!schema || typeof schema !== "object") return schema || {};
  if (!event || typeof event !== "object") return schema;
  const sections = Array.isArray(schema.sections) ? schema.sections : null;
  if (!sections) return schema;

  const name = str(event.name);
  const description = str(event.description);
  const cover = str(event.cover_image);
  const venue = str(event.venue_name);
  const eventType = str(event.event_type_name);
  let changed = false;

  const nextSections = sections.map((sec) => {
    if (!sec || typeof sec !== "object") return sec;
    const type = String((sec as { type?: string }).type || "");
    const props = {
      ...(((sec as { props?: Record<string, unknown> }).props || {}) as Record<
        string,
        unknown
      >),
    };

    if (type === "hero" && isTemplateHeroHeadline(props.headline)) {
      if (name) props.headline = name;
      if (description && str(props.subheadline)) {
        props.subheadline = description;
      }
      if (description && str(props.body)) props.body = description;
      if (cover) {
        props.backgroundImageUrl = cover;
        props.variant = "image";
      }
      if (eventType) props.badgeText = eventType;
      if (venue) props.sessionLocation = venue;
      changed = true;
    }

    if (type === "site_navigation" && name) {
      const logo = str(props.logo_text);
      if (!logo || isTemplateHeroHeadline(logo) || logo === "Your brand") {
        props.logo_text = name.slice(0, 48);
        changed = true;
      }
    }

    return { ...sec, props };
  });

  return changed ? { ...schema, sections: nextSections } : schema;
}

export function formIdFromLandingDocument(
  doc: Record<string, unknown> | null | undefined,
): string {
  const sections = doc?.sections;
  if (!Array.isArray(sections)) return "";
  for (const prefer of [
    "registration",
    "book_demo",
    "meeting_booking",
    "contact",
    "attendees",
  ]) {
    for (const sec of sections) {
      if (!sec || typeof sec !== "object") continue;
      if (sec.type !== prefer) continue;
      const props = sec.props as Record<string, unknown> | undefined;
      const fid = props?.form_id;
      if (fid) return String(fid);
    }
  }
  return "";
}

export function resolveRegistrationFormId(
  sectionProps: Record<string, unknown>,
  event: Record<string, unknown> | null | undefined,
): string {
  const fromSection = sectionProps?.form_id;
  if (fromSection) return String(fromSection);
  const rf = event?.registration_form as { id?: string } | undefined;
  return rf?.id ? String(rf.id) : "";
}

export function landingSectionPad(
  previewLayout: "mobile" | "tablet" | "desktop",
  variant: "default" | "compact" | "wide" = "default",
): string {
  const x =
    previewLayout === "mobile"
      ? "px-5"
      : previewLayout === "tablet"
        ? "px-8"
        : "px-10";
  if (variant === "compact") {
    const y = previewLayout === "mobile" ? "py-8" : "py-10";
    return `${x} ${y}`;
  }
  if (variant === "wide") {
    const y = previewLayout === "mobile" ? "py-12" : "py-16";
    return `${x} ${y}`;
  }
  const y =
    previewLayout === "mobile"
      ? "py-14"
      : previewLayout === "tablet"
        ? "py-16"
        : "py-20 lg:py-24";
  return `${x} ${y}`;
}

export function useLandingPreviewLayout(): "mobile" | "tablet" | "desktop" {
  const [layout, setLayout] = useState<"mobile" | "tablet" | "desktop">("desktop");

  useEffect(() => {
    if (typeof window === "undefined") return;

    const resolve = () => {
      const w = window.innerWidth;
      if (w < 640) setLayout("mobile");
      else if (w < 1024) setLayout("tablet");
      else setLayout("desktop");
    };

    resolve();
    window.addEventListener("resize", resolve);
    return () => window.removeEventListener("resize", resolve);
  }, []);

  return layout;
}

export type AgendaDayOption = { key: string; label: string };

function agendaDayStr(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** Normalized day tabs for agenda_overview (and similar schedule layouts). */
export function normalizeAgendaDays(p: Record<string, unknown>): AgendaDayOption[] {
  const raw = Array.isArray(p.days) ? p.days : [];
  const parsed = raw
    .map((it, i) => {
      const row = typeof it === "object" && it ? it : {};
      const key = agendaDayStr(row.key) || String(i + 1);
      const label = agendaDayStr(row.label) || `Day ${key}`;
      return { key, label };
    })
    .filter((row) => row.key && row.label);

  if (parsed.length) return parsed;

  return [
    { key: "1", label: "Day 1" },
    { key: "2", label: "Day 2" },
    { key: "3", label: "Day 3" },
  ];
}
