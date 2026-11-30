import type { IconType } from "react-icons";
import {
  HiOutlineBuildingStorefront,
  HiOutlineGlobeAlt,
  HiOutlineHandRaised,
  HiOutlineIdentification,
  HiOutlineMicrophone,
  HiOutlineQrCode,
  HiOutlineSquares2X2,
  HiOutlineTag,
  HiOutlineTicket,
} from "react-icons/hi2";

export type QrTypeVisual = {
  color: string;
  bg: string;
  label: string;
  shortLabel: string;
  icon: IconType;
};

export const QR_TYPE_CONFIG: Record<string, QrTypeVisual> = {
  REGISTRATION: {
    color: "#e11d48",
    bg: "#fff1f2",
    label: "Registration",
    shortLabel: "Reg",
    icon: HiOutlineTicket,
  },
  BADGE: {
    color: "#2563eb",
    bg: "#eff6ff",
    label: "Badge",
    shortLabel: "Badge",
    icon: HiOutlineIdentification,
  },
  BOOTH: {
    color: "#16a34a",
    bg: "#f0fdf4",
    label: "Booth",
    shortLabel: "Booth",
    icon: HiOutlineBuildingStorefront,
  },
  SESSION: {
    color: "#ea580c",
    bg: "#fff7ed",
    label: "Session",
    shortLabel: "Session",
    icon: HiOutlineMicrophone,
  },
  SPONSOR: {
    color: "#9333ea",
    bg: "#fdf4ff",
    label: "Sponsor",
    shortLabel: "Sponsor",
    icon: HiOutlineHandRaised,
  },
  NETWORKING: {
    color: "#0d9488",
    bg: "#f0fdfa",
    label: "Networking",
    shortLabel: "Network",
    icon: HiOutlineGlobeAlt,
  },
  CUSTOM: {
    color: "#64748b",
    bg: "#f8fafc",
    label: "Custom",
    shortLabel: "Custom",
    icon: HiOutlineTag,
  },
};

export type QRTypeKey = keyof typeof QR_TYPE_CONFIG;

/** Legacy + display types still used by existing QR codes and filter tabs. */
export const QR_BUILTIN_TYPE_KEYS = Object.keys(QR_TYPE_CONFIG).filter(
  (k) => k !== "CUSTOM",
) as QRTypeKey[];

/**
 * Functional channel types offered when creating a QR.
 * Touchpoint attribution (booth, dinner, branding) belongs on Activity.
 */
export const QR_CHANNEL_TYPE_KEYS: QRTypeKey[] = [
  "REGISTRATION",
  "BADGE",
  "NETWORKING",
];

export const DEFAULT_QR_CHANNEL_TYPE: QRTypeKey = "REGISTRATION";

export function getQrTypeVisual(
  type: string,
  customType?: string | null,
): QrTypeVisual {
  if (type === "CUSTOM" && customType?.trim()) {
    return {
      ...QR_TYPE_CONFIG.CUSTOM,
      label: customType.trim(),
      shortLabel: customType.trim(),
    };
  }
  return QR_TYPE_CONFIG[type] || QR_TYPE_CONFIG.REGISTRATION;
}

export function getQrTypeLabel(type: string, customType?: string | null): string {
  return getQrTypeVisual(type, customType).label;
}

export function defaultDestinationForType(
  _type: QRTypeKey,
  eventPublicUrl: string,
): string {
  return eventPublicUrl;
}

export function buildQrFilterTabs(
  items: { type: string; custom_type?: string | null }[],
): {
  value: string;
  label: string;
  icon: IconType;
  count: number;
}[] {
  const tabs: {
    value: string;
    label: string;
    icon: IconType;
    count: number;
  }[] = [
    {
      value: "ALL",
      label: "All",
      icon: HiOutlineSquares2X2,
      count: items.length,
    },
  ];

  for (const key of QR_BUILTIN_TYPE_KEYS) {
    const cfg = QR_TYPE_CONFIG[key];
    const count = items.filter((q) => q.type === key).length;
    if (count === 0) continue;
    tabs.push({
      value: key,
      label: cfg.label,
      icon: cfg.icon,
      count,
    });
  }

  const customNames = [
    ...new Set(
      items
        .filter((q) => q.type === "CUSTOM" && q.custom_type?.trim())
        .map((q) => q.custom_type!.trim()),
    ),
  ].sort();

  for (const name of customNames) {
    tabs.push({
      value: `CUSTOM:${name}`,
      label: name,
      icon: HiOutlineTag,
      count: items.filter(
        (q) => q.type === "CUSTOM" && q.custom_type?.trim() === name,
      ).length,
    });
  }

  return tabs;
}

export function matchesQrFilter(
  item: { type: string; custom_type?: string | null },
  filter: string,
): boolean {
  if (filter === "ALL") return true;
  if (filter.startsWith("CUSTOM:")) {
    const name = filter.slice("CUSTOM:".length);
    return item.type === "CUSTOM" && item.custom_type?.trim() === name;
  }
  return item.type === filter;
}
