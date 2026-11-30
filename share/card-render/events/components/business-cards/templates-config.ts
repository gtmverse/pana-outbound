// Vendored from frontend/components/business-cards/templates-config.ts by scripts/sync-card-render.sh — do not edit here.
import { BusinessCardTemplate, BusinessCardConfiguration } from "./types";

/**
 * Generates the default name for a newly created business card template.
 * The 1st template is named "Default Template".
 * Subsequent templates are named "Template 1", "Template 2", etc.
 */
export function getNewTemplateDefaultName(
  templates?: BusinessCardConfiguration[] | null,
): string {
  if (!templates || templates.length === 0) {
    return "Default Template";
  }

  let maxIndex = 0;
  for (const t of templates) {
    const match = t.name?.match(/^Template\s*(\d+)$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > maxIndex) {
        maxIndex = num;
      }
    }
  }

  if (maxIndex > 0) {
    return `Template ${maxIndex + 1}`;
  }

  return `Template ${templates.length}`;
}

export const BUSINESS_CARD_TEMPLATES: BusinessCardTemplate[] = [
  {
    id: "template-15",
    name: "Full Contact Portrait",
    orientation: "portrait",
    backgroundColor: "#FFFFFF",
    accentColor: "#2c8cf5",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-13",
    name: "Professional Banner (QR Top)",
    orientation: "portrait",
    backgroundColor: "#FFFFFF",
    accentColor: "#2c8cf5",
    qrCodeColor: "#000000",
    qrCodePosition: "top-right",
    layout: "modern",
  },
  {
    id: "template-14",
    name: "Professional Banner (QR Bottom)",
    orientation: "portrait",
    backgroundColor: "#FFFFFF",
    accentColor: "#2c8cf5",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
];

/** Individual-plan gallery: original portraits plus role layouts. */
const EVENT_CONNECT_TEMPLATE: BusinessCardTemplate = {
  id: "template-26",
  name: "Event Connect",
  orientation: "portrait",
  backgroundColor: "#FFFFFF",
  accentColor: "#750cff",
  qrCodeColor: "#000000",
  qrCodePosition: "bottom-right",
  layout: "modern",
};

const STUDIO_PROFILE_TEMPLATES: BusinessCardTemplate[] = [
  ["template-29", "Pana Outbound", "#2a2a2a", "#fac607"],
  ["template-30", "Gradient Profile", "#ffffff", "#7b5cff"],
  ["template-31", "Visual Designer", "#fffdf8", "#f5c518"],
  ["template-36", "Rose Gold", "#f6efe8", "#c47a62"],
].map(([id, name, backgroundColor, accentColor]) => ({
  id,
  name,
  orientation: "portrait" as const,
  backgroundColor,
  accentColor,
  qrCodeColor: "#000000",
  qrCodePosition: "bottom-right" as const,
  layout: "modern" as const,
}));

export const INDIVIDUAL_BUSINESS_CARD_TEMPLATES: BusinessCardTemplate[] = [
  BUSINESS_CARD_TEMPLATES[0],
  EVENT_CONNECT_TEMPLATE,
  ...STUDIO_PROFILE_TEMPLATES,
  ...[
    ["template-38", "Gold Portrait", "#111111", "#fac607"],
    ["template-39", "Creator Lilac", "#f4f0ff", "#8460ff"],
    ["template-40", "Creator Cream", "#f6f1e8", "#111111"],
    ["template-41", "Founder Health", "#f4f7ff", "#14b8a6"],
    ["template-42", "Booth Yellow", "#f5f5f5", "#fac607"],
    ["template-43", "Cobalt Timeline", "#ffffff", "#1e40af"],
    ["template-46", "Alder Dark", "#101112", "#E9E7E1"],
    ["template-47", "Bluepoint Event", "#ffffff", "#1643B8"],
    ["template-48", "Campus", "#FFFDF5", "#EE694B"],
    ["template-49", "Daymark", "#F7F4EB", "#F4C454"],
    ["template-50", "Forma", "#F3EFF5", "#30213F"],
    ["template-51", "HumanKind", "#FFFEEE", "#DDE688"],
    ["template-52", "Maya", "#FFF9F8", "#292529"],
    ["template-53", "Moretti", "#FAF7F0", "#4F241F"],
    ["template-54", "Orbit", "#111826", "#A184CF"],
    ["template-55", "Pana Outbound", "#F4ECE3", "#FF5B37"],
    ["template-56", "Relay", "#F2FCF7", "#B82162"],
    ["template-57", "Solana", "#FFFDF8", "#B95135"],
    ["template-58", "Alder Canvas", "#222326", "#B9BCC0"],
    ["template-59", "Bluepoint Canvas", "#FFFFFF", "#2148C6"],
    ["template-60", "Campus Canvas", "#FFFDF5", "#EE694B"],
    ["template-61", "Daymark Canvas", "#F7F4EB", "#F4C454"],
    ["template-62", "Forma Canvas", "#FAF7FC", "#DCE7B4"],
    ["template-63", "HumanKind Canvas", "#FFFEEE", "#DDE688"],
    ["template-64", "Maya Canvas", "#FFF9F8", "#292529"],
    ["template-65", "Moretti Canvas", "#FAF7F0", "#4F241F"],
    ["template-66", "Orbit Canvas", "#151E2E", "#A184CF"],
    ["template-67", "Pana Canvas", "#FFF6EC", "#FC633C"],
    ["template-68", "Relay Canvas", "#F2FCF7", "#B82162"],
    ["template-69", "Solana Canvas", "#FFFDF8", "#B95135"],
    ["template-71", "Neon Campus", "#F8F7F0", "#CBF04A"],
  ].map(([id, name, backgroundColor, accentColor]) => ({
    id,
    name,
    orientation: "portrait" as const,
    backgroundColor,
    accentColor,
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right" as const,
    layout: "modern" as const,
  })),
  ...BUSINESS_CARD_TEMPLATES.slice(1),
];

/** Retired layouts — kept for existing cards, not offered in the template picker. */
const RETIRED_BUSINESS_CARD_TEMPLATES: BusinessCardTemplate[] = [
  // Halloween layouts are offered in Pana Olai only; kept here so existing Events cards still render.
  ...[
    ["template-70", "Afterhours", "#191424", "#FFA052"],
    ["template-72", "Pana Halloween", "#EFE1CC", "#E98D32"],
    ["template-73", "Moonlight", "#F5E8D4", "#F0820B"],
  ].map(([id, name, backgroundColor, accentColor]) => ({
    id,
    name,
    orientation: "portrait" as const,
    backgroundColor,
    accentColor,
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right" as const,
    layout: "modern" as const,
  })),
  {
    id: "template-35",
    name: "ID Card",
    orientation: "portrait",
    backgroundColor: "#071426",
    accentColor: "#2563eb",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-16",
    name: "Golden Luxury (Horizontal)",
    orientation: "landscape",
    backgroundColor: "#FEF3C7",
    accentColor: "#B45309",
    qrCodeColor: "#0f0f0f",
    qrCodePosition: "bottom-left",
    layout: "elegant",
  },
  {
    id: "template-17",
    name: "Dark Professional (Horizontal)",
    orientation: "landscape",
    backgroundColor: "#0f172a",
    accentColor: "#f8fafc",
    qrCodeColor: "#0f0f0f",
    qrCodePosition: "right",
    layout: "bold",
  },
  {
    id: "template-18",
    name: "Black & Yellow (Horizontal)",
    orientation: "landscape",
    backgroundColor: "#FBBF24",
    accentColor: "#0f0f0f",
    qrCodeColor: "#0f0f0f",
    qrCodePosition: "bottom-left",
    layout: "bold",
  },
  {
    id: "template-21",
    name: "Professional",
    orientation: "portrait",
    backgroundColor: "#FFFFFF",
    accentColor: "#111827",
    qrCodeColor: "#000000",
    qrCodePosition: "top-right",
    layout: "modern",
  },
  {
    id: "template-22",
    name: "Executive",
    orientation: "portrait",
    backgroundColor: "#0f172a",
    accentColor: "#0f172a",
    qrCodeColor: "#000000",
    qrCodePosition: "top-right",
    layout: "bold",
  },
  {
    id: "template-23",
    name: "Consultant",
    orientation: "portrait",
    backgroundColor: "#f4eee6",
    accentColor: "#8b5e3c",
    qrCodeColor: "#000000",
    qrCodePosition: "top-right",
    layout: "elegant",
  },
  {
    id: "template-24",
    name: "Investor",
    orientation: "portrait",
    backgroundColor: "#12261d",
    accentColor: "#12261d",
    qrCodeColor: "#000000",
    qrCodePosition: "top-right",
    layout: "bold",
  },
  {
    id: "template-25",
    name: "Profile",
    orientation: "portrait",
    backgroundColor: "#111111",
    accentColor: "#D4F34A",
    qrCodeColor: "#000000",
    qrCodePosition: "top-right",
    layout: "modern",
  },
  {
    id: "template-44",
    name: "Crimson Timeline",
    orientation: "portrait",
    backgroundColor: "#ffffff",
    accentColor: "#dc2626",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-45",
    name: "Lime Timeline",
    orientation: "portrait",
    backgroundColor: "#0f172a",
    accentColor: "#a3e635",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "bold",
  },
  {
    id: "template-27",
    name: "Lensfold Dark",
    orientation: "portrait",
    backgroundColor: "#110a06",
    accentColor: "#fac607",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-28",
    name: "Lensfold Light",
    orientation: "portrait",
    backgroundColor: "#f6f1e8",
    accentColor: "#fac607",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-32",
    name: "Mint Mosaic",
    orientation: "portrait",
    backgroundColor: "#1b1c22",
    accentColor: "#2ec4b6",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-33",
    name: "Studio Forma",
    orientation: "portrait",
    backgroundColor: "#fff7f8",
    accentColor: "#ff4d8d",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-34",
    name: "Consultant Profile",
    orientation: "portrait",
    backgroundColor: "#f4f1ec",
    accentColor: "#111111",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
  {
    id: "template-37",
    name: "Enterprise SaaS",
    orientation: "portrait",
    backgroundColor: "#f8fafc",
    accentColor: "#2563eb",
    qrCodeColor: "#000000",
    qrCodePosition: "bottom-right",
    layout: "modern",
  },
];

/** Older DB rows defaulted to ids that are not in `BUSINESS_CARD_TEMPLATES` (template-13…15). */
const LEGACY_LAYOUT_ID_MAP: Record<string, string> = {
  "template-6": "template-13",
};

/**
 * Map legacy/stale `layout_id` values to the current preset list so previews and aspect
 * ratios match `getTemplateComponent` (which falls back to Template13 for unknown ids).
 */
export function normalizeBusinessCardLayoutId(
  layoutId: string | null | undefined,
): string {
  if (layoutId == null || typeof layoutId !== "string") return "template-15";
  const trimmed = layoutId.trim();
  if (!trimmed) return "template-15";
  return LEGACY_LAYOUT_ID_MAP[trimmed] ?? trimmed;
}

/** Resolve active or retired template metadata (e.g. for cards saved before a layout was removed). */
export function resolveBusinessCardTemplate(
  layoutId: string | null | undefined,
): BusinessCardTemplate {
  const id = normalizeBusinessCardLayoutId(layoutId);
  return (
    BUSINESS_CARD_TEMPLATES.find((t) => t.id === id) ??
    INDIVIDUAL_BUSINESS_CARD_TEMPLATES.find((t) => t.id === id) ??
    RETIRED_BUSINESS_CARD_TEMPLATES.find((t) => t.id === id) ??
    BUSINESS_CARD_TEMPLATES[0]
  );
}
