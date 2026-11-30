import { CRM_PROVIDER_LABELS, resolveCrmSyncProvider } from "@/lib/leadCrm";

export const LEAD_SOURCE_LABELS: Record<string, string> = {
  qr: "QR Scan",
  ocr: "Badge",
  manual: "Manual Entry",
  crm: "CRM Sync",
  demo_booking: "Demo Booking",
  calendly: "Calendly",
  google_meet: "Google Meet",
  csv: "CSV Import",
  business_card: "Business Card",
  form: "Form",
  scanned: "Scanned Leads",
  pre_event_signal: "Pre-Event Signal",
  hubspot: "HubSpot",
  attio: "Attio",
  pipedrive: "Pipedrive",
  salesforce: "Salesforce",
  "zoho-crm": "Zoho CRM",
  "microsoft-dynamics-365": "Microsoft Dynamics 365",
  knowlarity: "Knowlarity Call",
};

export const LEAD_SOURCE_FILTER_OPTIONS = [
  { value: "all", label: "All sources" },
  { value: "form", label: "Form" },
  { value: "qr", label: "QR Scan" },
  { value: "ocr", label: "Badge" },
  { value: "manual", label: "Manual Entry" },
  { value: "crm", label: "CRM Sync" },
  { value: "hubspot", label: "HubSpot" },
  { value: "attio", label: "Attio" },
  { value: "zoho-crm", label: "Zoho CRM" },
  { value: "csv", label: "CSV Import" },
  { value: "demo_booking", label: "Demo Booking" },
  { value: "calendly", label: "Calendly" },
  { value: "google_meet", label: "Google Meet" },
  { value: "business_card", label: "Business Card" },
] as const;

export function leadSourceLabel(
  source: string | null | undefined,
  rawPayload?: Record<string, unknown> | null,
  eventChannel?: string | null,
): string {
  if (!source) return "—";
  const crmProvider = resolveCrmSyncProvider({
    source,
    event_channel: eventChannel,
    raw_payload: rawPayload,
  });
  if (crmProvider) {
    return CRM_PROVIDER_LABELS[crmProvider] || crmProvider.replace(/-/g, " ");
  }
  if (source === "demo_booking" && rawPayload && typeof rawPayload === "object") {
    const demoSource = String(
      rawPayload.demo_booking_source || rawPayload.source || "",
    ).toLowerCase();
    const demoMode = String(
      rawPayload.demo_booking_mode || rawPayload.mode || "",
    ).toLowerCase();
    if (demoSource === "calendly" || demoMode === "calendly") return "Calendly";
    if (demoMode === "google_meet" || demoMode === "virtual") {
      return "Google Meet";
    }
  }
  return LEAD_SOURCE_LABELS[source] || source.replace(/_/g, " ");
}

/** Attribution fields exposed as optional leads table columns. */
export const LEAD_ATTRIBUTION_COLUMNS = [
  { key: "utm_source", label: "UTM Source" },
  { key: "utm_medium", label: "UTM Medium" },
  { key: "utm_campaign", label: "UTM Campaign" },
  { key: "utm_content", label: "UTM Content" },
  { key: "utm_term", label: "UTM Term" },
  { key: "utm_id", label: "UTM ID" },
  { key: "utm_creative_format", label: "Creative Format" },
  { key: "utm_marketing_tactic", label: "Marketing Tactic" },
  { key: "referrer", label: "Referrer" },
] as const;

export type LeadAttributionFieldKey =
  (typeof LEAD_ATTRIBUTION_COLUMNS)[number]["key"];

const ATTRIBUTION_KEY_SET = new Set<string>(
  LEAD_ATTRIBUTION_COLUMNS.map((c) => c.key),
);

export function leadAttributionTooltip(
  rawPayload: Record<string, unknown> | null | undefined,
): string | null {
  if (!rawPayload || typeof rawPayload !== "object") return null;
  const attr = rawPayload.attribution as Record<string, string> | undefined;
  if (!attr || typeof attr !== "object") return null;
  const parts: string[] = [];
  for (const { key, label } of LEAD_ATTRIBUTION_COLUMNS) {
    const val = (attr[key] || "").trim();
    if (val) parts.push(`${label}: ${val}`);
  }
  return parts.length ? parts.join("\n") : null;
}

export function isLeadAttributionColumn(
  columnId: string,
): columnId is LeadAttributionFieldKey {
  return ATTRIBUTION_KEY_SET.has(columnId);
}

export function getLeadAttribution(
  lead: { raw_payload?: Record<string, unknown> | null } | null | undefined,
): Record<string, string> | null {
  const raw = lead?.raw_payload;
  if (!raw || typeof raw !== "object") return null;
  const attr = raw.attribution;
  if (!attr || typeof attr !== "object") return null;
  return attr as Record<string, string>;
}

export function getLeadAttributionValue(
  lead: { raw_payload?: Record<string, unknown> | null } | null | undefined,
  key: LeadAttributionFieldKey,
): string {
  const attr = getLeadAttribution(lead);
  const val = attr?.[key];
  if (val == null || val === "") return "";
  return String(val).trim();
}

export function formatReferrerForDisplay(referrer: string): {
  short: string;
  full: string | null;
} {
  const full = (referrer || "").trim();
  if (!full) return { short: "—", full: null };
  try {
    const u = new URL(full);
    return { short: u.hostname || full, full };
  } catch {
    return { short: full.length > 48 ? `${full.slice(0, 45)}…` : full, full };
  }
}

/** Sort key prefix for UTM attribution columns (matches backend `attr.<key>`). */
export const LEAD_ATTRIBUTION_SORT_PREFIX = "attr.";

/** Column defs for leads list (hidden by default, toggle via view settings). */
export function buildLeadAttributionListColumns() {
  const head =
    "min-w-[7.5rem] max-w-[12rem] whitespace-nowrap text-gray-700 font-semibold";
  return LEAD_ATTRIBUTION_COLUMNS.map(({ key, label }) => ({
    id: key,
    label,
    sortField: `${LEAD_ATTRIBUTION_SORT_PREFIX}${key}` as string | null,
    alwaysVisible: false,
    defaultVisible: false,
    columnGroup: "attribution" as const,
    headClassName: head,
    headerButtonClassName: "inline-flex items-center px-1 py-0.5",
  }));
}
