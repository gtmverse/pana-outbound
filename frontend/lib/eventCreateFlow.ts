import { workspacePath } from "@/lib/workspacePath";

export type EventParticipation = "owned" | "sponsored";

export const DEFAULT_EVENT_PARTICIPATION: EventParticipation = "sponsored";

export function isOwnedParticipation(
  customFields?: Record<string, unknown> | null,
): boolean {
  return customFields?.event_participation === "owned";
}

export function isOwnedEvent(
  event: { custom_fields_data?: Record<string, unknown> } | null | undefined,
): boolean {
  return isOwnedParticipation(event?.custom_fields_data);
}

export type EventSubtypeRecord = {
  subtype_id: string;
  name: string;
  metadata?: Record<string, unknown>;
};

export type EventTypeRecord = {
  type_id: string;
  name: string;
  is_system_default?: boolean;
  metadata?: {
    ownership?: EventParticipation;
    legacy?: boolean;
    coming_soon?: boolean;
    label?: string;
    sort_order?: number;
    format_key?: string;
  };
  subtypes_data?: EventSubtypeRecord[];
};

export const EVENT_TYPES_PAGE_SIZE = 200;

export function typesListFromResponse(types: unknown): EventTypeRecord[] {
  const raw = Array.isArray(types)
    ? types
    : (types as { data?: EventTypeRecord[]; results?: EventTypeRecord[] })
        ?.data ||
      (types as { results?: EventTypeRecord[] })?.results ||
      [];
  return raw.filter(
    (type): type is EventTypeRecord =>
      Boolean(type && typeof type === "object" && type.type_id),
  );
}

export function eventTypesApiUrl(workspaceId: string): string {
  return `/v1/${workspaceId}/types/?page_size=${EVENT_TYPES_PAGE_SIZE}`;
}

export function getTypeDisplayName(
  type: EventTypeRecord | null | undefined,
): string {
  if (!type) return "";
  return type.metadata?.label || type.name || "";
}

export function isTypeComingSoon(
  type: EventTypeRecord | null | undefined,
): boolean {
  return Boolean(type?.metadata?.coming_soon);
}

export function typeSortOrder(type: EventTypeRecord | null | undefined): number {
  return type?.metadata?.sort_order ?? 99;
}

function dedupeTypesByDisplayName(types: EventTypeRecord[]): EventTypeRecord[] {
  const byName = new Map<string, EventTypeRecord>();
  for (const type of types) {
    const key = getTypeDisplayName(type).trim().toLowerCase();
    if (!key) continue;
    const existing = byName.get(key);
    if (!existing || typeSortOrder(type) < typeSortOrder(existing)) {
      byName.set(key, type);
    }
  }
  return Array.from(byName.values());
}

/** Types for new selection filtered by ownership; excludes legacy unless already selected. */
export function filterTypesForParticipation(
  types: EventTypeRecord[],
  participation: EventParticipation,
  selectedTypeId?: string,
): EventTypeRecord[] {
  const filtered = types.filter((type) => {
    if (!type?.type_id) return false;
    if (selectedTypeId && type.type_id === selectedTypeId) return true;
    if (type.metadata?.legacy) return false;
    if (type.metadata?.coming_soon) return false;
    return type.metadata?.ownership === participation;
  });

  return dedupeTypesByDisplayName(filtered).sort(
    (a, b) => typeSortOrder(a) - typeSortOrder(b),
  );
}

/** Default sponsored format — In-person (excludes coming-soon types). */
export function defaultSponsoredEventTypeId(
  types: EventTypeRecord[],
): string {
  const sponsored = filterTypesForParticipation(types, "sponsored");
  const inPerson = sponsored.find(
    (type) =>
      type.metadata?.format_key === "in_person" ||
      getTypeDisplayName(type).trim().toLowerCase() === "in-person",
  );
  return inPerson?.type_id || sponsored[0]?.type_id || "";
}

/** Keyword hints for inferring subtype from event name (most specific first). */
const SUBTYPE_KEYWORD_HINTS: Array<{ keywords: string[]; subtypeName: string }> =
  [
    { keywords: ["trade show", "tradeshow"], subtypeName: "Trade Show" },
    { keywords: ["user conference"], subtypeName: "User Conference" },
    { keywords: ["partner conference"], subtypeName: "Partner Conference" },
    { keywords: ["customer conference"], subtypeName: "Customer Conference" },
    { keywords: ["roadshow"], subtypeName: "Roadshow" },
    { keywords: ["field event"], subtypeName: "Field Event" },
    { keywords: ["summit"], subtypeName: "Summit" },
    { keywords: ["expo", "exhibition"], subtypeName: "Expo" },
    { keywords: ["conference"], subtypeName: "Conference" },
  ];

function findSubtypeByName(
  subtypes: EventSubtypeRecord[],
  name: string,
): EventSubtypeRecord | undefined {
  const target = name.trim().toLowerCase();
  if (!target) return undefined;
  return subtypes.find(
    (subtype) => subtype.name?.trim().toLowerCase() === target,
  );
}

function inferSubtypeFromText(
  subtypes: EventSubtypeRecord[],
  text: string,
): EventSubtypeRecord | undefined {
  const haystack = text.trim().toLowerCase();
  if (!haystack) return undefined;

  for (const hint of SUBTYPE_KEYWORD_HINTS) {
    if (!hint.keywords.some((keyword) => haystack.includes(keyword))) continue;
    const match = findSubtypeByName(subtypes, hint.subtypeName);
    if (match) return match;
  }

  for (const subtype of subtypes) {
    const name = subtype.name?.trim().toLowerCase();
    if (name && haystack.includes(name)) {
      return subtype;
    }
  }

  return undefined;
}

/** Default subtype for a type — name/AI hints, then Conference, then first option. */
export function defaultSubtypeIdForType(
  type: EventTypeRecord | undefined,
  eventName?: string,
  aiEventType?: string,
): string {
  const subtypes = subtypesForType(type);
  if (!subtypes.length) return "";

  if (aiEventType) {
    const exact = findSubtypeByName(subtypes, aiEventType);
    if (exact) return exact.subtype_id;
    const inferred = inferSubtypeFromText(subtypes, aiEventType);
    if (inferred) return inferred.subtype_id;
  }

  if (eventName) {
    const inferred = inferSubtypeFromText(subtypes, eventName);
    if (inferred) return inferred.subtype_id;
  }

  const conference = findSubtypeByName(subtypes, "Conference");
  return conference?.subtype_id || subtypes[0]?.subtype_id || "";
}

export function defaultSponsoredEventSubtypeId(
  types: EventTypeRecord[],
  eventName?: string,
  aiEventType?: string,
): string {
  const typeId = defaultSponsoredEventTypeId(types);
  const type = types.find((row) => row.type_id === typeId);
  return defaultSubtypeIdForType(type, eventName, aiEventType);
}

export type EventTypeSubtypeHints = {
  eventName?: string;
  aiEventType?: string;
  format?: string;
  participation?: EventParticipation;
};

/** Map AI/directory hints to workspace type + subtype IDs. */
export function resolveEventTypeSubtype(
  types: EventTypeRecord[],
  hints: EventTypeSubtypeHints,
): { event_type: string; event_subtype: string } {
  const participation = hints.participation || DEFAULT_EVENT_PARTICIPATION;
  const visibleTypes = filterTypesForParticipation(types, participation);
  const format = (hints.format || "").trim().toLowerCase();

  let typeId = "";
  if (participation === "sponsored") {
    if (format.includes("virtual")) {
      typeId =
        visibleTypes.find((type) => type.metadata?.format_key === "virtual")
          ?.type_id || "";
    } else if (format.includes("hybrid")) {
      typeId =
        visibleTypes.find((type) => type.metadata?.format_key === "hybrid")
          ?.type_id || "";
    }
    if (!typeId) {
      typeId = defaultSponsoredEventTypeId(types);
    }
  } else {
    typeId =
      visibleTypes.find((type) => type.metadata?.format_key === "full_event")
        ?.type_id ||
      visibleTypes[0]?.type_id ||
      "";
  }

  const type = types.find((row) => row.type_id === typeId);
  const subtypeId = defaultSubtypeIdForType(
    type,
    hints.eventName,
    hints.aiEventType,
  );

  return { event_type: typeId, event_subtype: subtypeId };
}

export function prefillTypeSubtypeHints(
  customFields?: Record<string, unknown> | null,
): Pick<EventTypeSubtypeHints, "aiEventType" | "format"> {
  if (!customFields || typeof customFields !== "object") {
    return {};
  }
  const aiEventType =
    (customFields.discovered_event_type as string) ||
    (customFields.suggested_event_type as string) ||
    "";
  const format = (customFields.event_format as string) || "";
  return {
    aiEventType: aiEventType || undefined,
    format: format || undefined,
  };
}

/** Ensure the event's current type remains visible when editing legacy records. */
export function withSelectedTypeIncluded(
  types: EventTypeRecord[],
  visibleTypes: EventTypeRecord[],
  selectedTypeId?: string,
): EventTypeRecord[] {
  if (!selectedTypeId) return visibleTypes;
  if (visibleTypes.some((type) => type.type_id === selectedTypeId)) {
    return visibleTypes;
  }
  const selected = types.find((type) => type.type_id === selectedTypeId);
  if (!selected) return visibleTypes;
  return [...visibleTypes, selected].sort(
    (a, b) => typeSortOrder(a) - typeSortOrder(b),
  );
}

export function subtypesForType(
  type: EventTypeRecord | undefined,
  selectedSubtypeId?: string,
): EventSubtypeRecord[] {
  if (!type?.subtypes_data?.length) return [];
  return type.subtypes_data.filter((subtype) => {
    if (selectedSubtypeId && subtype.subtype_id === selectedSubtypeId) {
      return true;
    }
    return !subtype.metadata?.legacy;
  });
}

export function buildCreateEventHref(
  workspaceId: string,
  params: Record<string, string | undefined | null>,
) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value != null && value !== "") qs.set(key, String(value));
  });
  const base = workspacePath(workspaceId, "/create");
  const query = qs.toString();
  return query ? `${base}?${query}` : base;
}

export function filterDiscoveredEvents(
  rows: Array<{ event_name?: string; payload?: { event_name?: string } }>,
  query: string,
) {
  const q = query.trim().toLowerCase();
  if (!q) return rows.slice(0, 12);
  return rows
    .filter((row) => {
      const name = row.event_name || row.payload?.event_name || "";
      return name.trim().toLowerCase().includes(q);
    })
    .slice(0, 12);
}

/** True when a discovered row has not ended yet (client-side safety net). */
export function isUpcomingDiscoveredEvent(
  row: { start_date?: string | null; end_date?: string | null },
  today = new Date(),
): boolean {
  const ref = today.toISOString().slice(0, 10);
  const end = row.end_date ? String(row.end_date).slice(0, 10) : "";
  const start = row.start_date ? String(row.start_date).slice(0, 10) : "";
  if (end) return end >= ref;
  if (start) return start >= ref;
  return false;
}

export function filterUpcomingDiscoveredEvents<
  T extends { start_date?: string | null; end_date?: string | null },
>(rows: T[], today = new Date()): T[] {
  return rows.filter((row) => isUpcomingDiscoveredEvent(row, today));
}

/** Goal metrics we do not auto-prefill on sponsored event create. */
export const SPONSORED_GOAL_PREFILL_FIELD_KEYS = [
  "allocated_budget",
  "expected_revenue",
  "expected_leads",
  "expected_demo_bookings",
] as const;

function resolvePrefillParticipation(
  prev: Record<string, unknown>,
  extras: Record<string, unknown>,
): EventParticipation {
  const fromExtras = extras.event_participation;
  if (fromExtras === "owned" || fromExtras === "sponsored") {
    return fromExtras;
  }
  const customFields = prev.custom_fields_data;
  if (
    customFields &&
    typeof customFields === "object" &&
    (customFields as Record<string, unknown>).event_participation === "owned"
  ) {
    return "owned";
  }
  return DEFAULT_EVENT_PARTICIPATION;
}

/** Merge API prefill payload into create-event form state (discovered or directory). */
export function applyEventPrefillToFormData(
  prev: Record<string, unknown>,
  pf: Record<string, unknown>,
  userEmail: string,
  extras: Record<string, unknown> = {},
) {
  const sd =
    pf.start_date != null ? String(pf.start_date).slice(0, 10) : "";
  const ed = pf.end_date != null ? String(pf.end_date).slice(0, 10) : "";
  const participation = resolvePrefillParticipation(prev, extras);
  const skipGoalPrefill = participation !== "owned";

  const merged: Record<string, unknown> = {
    ...prev,
    name: pf.name ?? prev.name ?? "",
    description: pf.description ?? prev.description ?? "",
    start_date: sd || prev.start_date || "",
    end_date: ed || prev.end_date || "",
    timezone: pf.timezone ?? prev.timezone ?? "",
    venue_name: pf.venue_name ?? prev.venue_name ?? "",
    city: pf.city ?? prev.city ?? "",
    state: pf.state ?? prev.state ?? "",
    country: pf.country ?? prev.country ?? "",
    map_link: pf.map_link ?? prev.map_link ?? "",
    cover_image: pf.cover_image ?? prev.cover_image ?? "",
    ...(pf.event_type ? { event_type: pf.event_type } : {}),
    ...(pf.event_subtype ? { event_subtype: pf.event_subtype } : {}),
    allocated_budget: pf.allocated_budget ?? prev.allocated_budget ?? null,
    expected_revenue: pf.expected_revenue ?? prev.expected_revenue ?? null,
    expected_leads: pf.expected_leads ?? prev.expected_leads ?? null,
    expected_demo_bookings:
      pf.expected_demo_bookings ?? prev.expected_demo_bookings ?? null,
    organizer:
      Array.isArray(pf.organizer) && pf.organizer.length
        ? pf.organizer
        : userEmail
          ? [userEmail]
          : prev.organizer,
    custom_fields_data: {
      ...(typeof prev.custom_fields_data === "object" && prev.custom_fields_data
        ? prev.custom_fields_data
        : {}),
      ...(typeof pf.custom_fields_data === "object" && pf.custom_fields_data
        ? pf.custom_fields_data
        : {}),
      ...extras,
    },
  };

  if (skipGoalPrefill) {
    for (const key of SPONSORED_GOAL_PREFILL_FIELD_KEYS) {
      merged[key] = prev[key] ?? null;
    }
  }

  return merged;
}
