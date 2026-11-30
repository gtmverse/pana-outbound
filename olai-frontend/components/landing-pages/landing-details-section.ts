import type { LucideIcon } from "lucide-react";
import {
  Building2,
  Calendar,
  Clock,
  Globe2,
  MapPin,
  Ticket,
  Users,
} from "lucide-react";

import { formatPublicEventDate } from "./landing-live-helpers";

export type DetailTile = {
  label: string;
  icon: string;
  primary: string;
  secondary: string;
};

export const DEFAULT_DETAIL_TILES: DetailTile[] = [
  { label: "Date & time", icon: "clock", primary: "", secondary: "" },
  { label: "Venue", icon: "building", primary: "", secondary: "" },
  { label: "Location", icon: "map-pin", primary: "", secondary: "" },
];

export const DETAIL_ICON_OPTIONS: { value: string; label: string; Icon: LucideIcon }[] = [
  { value: "clock", label: "Clock", Icon: Clock },
  { value: "calendar", label: "Calendar", Icon: Calendar },
  { value: "building", label: "Building", Icon: Building2 },
  { value: "map-pin", label: "Map pin", Icon: MapPin },
  { value: "globe", label: "Globe", Icon: Globe2 },
  { value: "users", label: "People", Icon: Users },
  { value: "ticket", label: "Ticket", Icon: Ticket },
];

export const DETAIL_ICON_MAP: Record<string, LucideIcon> = Object.fromEntries(
  DETAIL_ICON_OPTIONS.map(({ value, Icon }) => [value, Icon]),
);

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function propText(v: unknown): string {
  return str(v).trim();
}

function formatEventTime(value: unknown): string {
  const raw = propText(value);
  if (!raw) return "";
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(raw)) {
    const [h, m] = raw.split(":");
    const d = new Date();
    d.setHours(Number(h), Number(m), 0, 0);
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function resolveDetailLiveValues(
  ev: Record<string, unknown> | null | undefined,
): Array<{ primary: string; secondary: string }> {
  return [
    {
      primary: formatPublicEventDate(ev?.start_date),
      secondary: formatEventTime(ev?.start_time),
    },
    {
      primary: ev?.venue_name ? String(ev.venue_name) : "",
      secondary: ev?.address ? String(ev.address) : "",
    },
    {
      primary: ev?.city ? String(ev.city) : "",
      secondary: [ev?.state, ev?.country].filter(Boolean).map(String).join(", "),
    },
  ];
}

export function normalizeDetailTiles(p: Record<string, unknown>): DetailTile[] {
  if (Array.isArray(p.items) && p.items.length > 0) {
    return p.items.map((raw, i) => {
      const row = typeof raw === "object" && raw ? (raw as Record<string, unknown>) : {};
      const fallback = DEFAULT_DETAIL_TILES[i] ?? DEFAULT_DETAIL_TILES[0];
      return {
        label: propText(row.label) || fallback.label,
        icon: propText(row.icon) || fallback.icon,
        primary: propText(row.primary),
        secondary: propText(row.secondary),
      };
    });
  }

  const labels =
    typeof p.presetLabels === "string" && p.presetLabels.trim()
      ? p.presetLabels.split("|").map((s) => s.trim())
      : DEFAULT_DETAIL_TILES.map((tile) => tile.label);

  return labels.map((label, i) => ({
    ...(DEFAULT_DETAIL_TILES[i] ?? DEFAULT_DETAIL_TILES[0]),
    label: label || DEFAULT_DETAIL_TILES[i]?.label || "Detail",
  }));
}

export function detailIconFor(key: string): LucideIcon {
  return DETAIL_ICON_MAP[key] ?? Clock;
}
