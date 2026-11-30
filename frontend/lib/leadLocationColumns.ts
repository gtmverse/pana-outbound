/** Optional leads table columns for IP-derived and contact location fields. */

export const LEAD_IP_GEO_COLUMNS = [
  { key: "ip_country", label: "IP Country", sortField: "ip_country" },
  { key: "ip_state", label: "IP State", sortField: "ip_state" },
  { key: "ip_city", label: "IP City", sortField: "ip_city" },
  { key: "capture_ip", label: "Capture IP", sortField: "capture_ip" },
] as const;

export const LEAD_CONTACT_LOCATION_COLUMNS = [
  { key: "country", label: "Country", sortField: "country" },
  { key: "state", label: "State", sortField: "state" },
  { key: "city", label: "City", sortField: "city" },
] as const;

export type LeadIpGeoColumnKey = (typeof LEAD_IP_GEO_COLUMNS)[number]["key"];
export type LeadContactLocationColumnKey =
  (typeof LEAD_CONTACT_LOCATION_COLUMNS)[number]["key"];
export type LeadLocationColumnKey =
  | LeadIpGeoColumnKey
  | LeadContactLocationColumnKey;

const LOCATION_COLUMN_KEYS = new Set<string>([
  ...LEAD_IP_GEO_COLUMNS.map((c) => c.key),
  ...LEAD_CONTACT_LOCATION_COLUMNS.map((c) => c.key),
]);

export function isLeadLocationColumn(columnId: string): columnId is LeadLocationColumnKey {
  return LOCATION_COLUMN_KEYS.has(columnId);
}

export function formatLeadIpLocation(lead: {
  ip_city?: string;
  ip_state?: string;
  ip_country?: string;
}): string {
  return [lead.ip_city, lead.ip_state, lead.ip_country].filter(Boolean).join(", ");
}

const HEAD_CLASS =
  "min-w-[7.5rem] max-w-[12rem] whitespace-nowrap text-gray-700 font-semibold";

function buildGroupColumns(
  columns: readonly { key: string; label: string; sortField: string }[],
  columnGroup: "ip_location" | "contact_location",
) {
  return columns.map(({ key, label, sortField }) => ({
    id: key,
    label,
    sortField,
    alwaysVisible: false as const,
    defaultVisible: false,
    columnGroup,
    headClassName: HEAD_CLASS,
    headerButtonClassName: "inline-flex items-center px-1 py-0.5",
  }));
}

export function buildLeadLocationListColumns() {
  return [
    ...buildGroupColumns(LEAD_IP_GEO_COLUMNS, "ip_location"),
    ...buildGroupColumns(LEAD_CONTACT_LOCATION_COLUMNS, "contact_location"),
  ];
}
