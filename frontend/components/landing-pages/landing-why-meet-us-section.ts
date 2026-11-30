import type { CSSProperties } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Award,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Compass,
  Crown,
  Flag,
  Gem,
  Gift,
  Globe2,
  Handshake,
  Heart,
  Layers,
  Lightbulb,
  LineChart,
  MapPin,
  MessageCircle,
  Mic,
  Network,
  PieChart,
  Presentation,
  Rocket,
  Shield,
  Sparkles,
  Star,
  Target,
  ThumbsUp,
  Ticket,
  TrendingUp,
  Users,
  Video,
  Zap,
} from "lucide-react";

import { foregroundOnHex } from "./landing-hero-helpers";
import { isHexColor, normalizeHex } from "./landing-section-surface";

export type WhyIconStyle = "accent" | "dark" | "outline" | "custom";

export type WhyMeetUsHighlight = {
  icon: string;
  icon_url: string;
  title: string;
  body: string;
  stat?: string;
};

export const WHY_MEET_US_ICON_OPTIONS: { value: string; label: string; Icon: LucideIcon }[] = [
  { value: "target", label: "Target", Icon: Target },
  { value: "users", label: "People", Icon: Users },
  { value: "handshake", label: "Handshake", Icon: Handshake },
  { value: "chart", label: "Bar chart", Icon: BarChart3 },
  { value: "trending", label: "Growth", Icon: TrendingUp },
  { value: "line-chart", label: "Line chart", Icon: LineChart },
  { value: "pie-chart", label: "Pie chart", Icon: PieChart },
  { value: "building", label: "Building", Icon: Building2 },
  { value: "briefcase", label: "Briefcase", Icon: Briefcase },
  { value: "zap", label: "Lightning", Icon: Zap },
  { value: "rocket", label: "Rocket", Icon: Rocket },
  { value: "sparkles", label: "Sparkles", Icon: Sparkles },
  { value: "lightbulb", label: "Idea", Icon: Lightbulb },
  { value: "award", label: "Award", Icon: Award },
  { value: "star", label: "Star", Icon: Star },
  { value: "shield", label: "Shield", Icon: Shield },
  { value: "check", label: "Check", Icon: CheckCircle2 },
  { value: "heart", label: "Heart", Icon: Heart },
  { value: "thumbs-up", label: "Thumbs up", Icon: ThumbsUp },
  { value: "calendar", label: "Calendar", Icon: Calendar },
  { value: "clock", label: "Clock", Icon: Clock },
  { value: "globe", label: "Globe", Icon: Globe2 },
  { value: "map-pin", label: "Location", Icon: MapPin },
  { value: "ticket", label: "Ticket", Icon: Ticket },
  { value: "message", label: "Message", Icon: MessageCircle },
  { value: "video", label: "Video", Icon: Video },
  { value: "mic", label: "Microphone", Icon: Mic },
  { value: "presentation", label: "Presentation", Icon: Presentation },
  { value: "layers", label: "Layers", Icon: Layers },
  { value: "network", label: "Network", Icon: Network },
  { value: "crown", label: "Crown", Icon: Crown },
  { value: "gem", label: "Gem", Icon: Gem },
  { value: "gift", label: "Gift", Icon: Gift },
  { value: "flag", label: "Flag", Icon: Flag },
  { value: "compass", label: "Compass", Icon: Compass },
  { value: "coffee", label: "Coffee", Icon: Coffee },
];

export const WHY_MEET_US_ICON_MAP: Record<string, LucideIcon> = Object.fromEntries(
  WHY_MEET_US_ICON_OPTIONS.map(({ value, Icon }) => [value, Icon]),
);

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export function whyMeetUsIconFor(name: unknown): LucideIcon {
  const key = str(name).toLowerCase();
  return WHY_MEET_US_ICON_MAP[key] ?? Target;
}

export function normalizeWhyMeetUsItems(p: Record<string, unknown>): WhyMeetUsHighlight[] {
  const raw = Array.isArray(p.items) ? p.items : [];
  return raw.map((row) => {
    const r = typeof row === "object" && row ? row : {};
    return {
      icon: str(r.icon) || "target",
      icon_url: str(r.icon_url),
      title: str(r.title),
      body: str(r.body),
      stat: str(r.stat),
    };
  });
}

export function whyMeetUsGridCols(count: number, mobile: boolean): string {
  if (mobile) return "grid-cols-1";
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 sm:grid-cols-2";
  if (count === 3) return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
  if (count === 4) return "grid-cols-1 sm:grid-cols-2";
  if (count === 5) return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5";
  return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4";
}

export function resolveWhyIconStyle(p: Record<string, unknown>): WhyIconStyle {
  const s = str(p.iconStyle);
  if (s === "dark" || s === "outline" || s === "custom") return s;
  return "accent";
}

export function resolveWhyIconTileAppearance(
  p: Record<string, unknown>,
  accentHex: string,
): { className: string; style?: CSSProperties } {
  const iconStyle = resolveWhyIconStyle(p);
  const customBg = str(p.iconBgColor);
  const customColor = str(p.iconColor);
  const hasBg = isHexColor(customBg);
  const hasColor = isHexColor(customColor);
  const accent = normalizeHex(accentHex, "#4f46e5");

  const base = "flex shrink-0 items-center justify-center rounded-2xl";

  if (iconStyle === "outline" && !hasBg && !hasColor) {
    return {
      className: `${base} border border-zinc-200 bg-white text-zinc-700 shadow-sm`,
    };
  }

  if (iconStyle === "dark" && !hasBg && !hasColor) {
    return {
      className: `${base} bg-zinc-900 text-white shadow-sm`,
    };
  }

  if (iconStyle === "accent" && !hasBg && !hasColor) {
    return {
      className: `${base} shadow-md`,
      style: { backgroundColor: accent, color: foregroundOnHex(accent) },
    };
  }

  let bg = accent;
  let color = foregroundOnHex(accent);
  let border: string | undefined;

  if (iconStyle === "dark") {
    bg = "#18181b";
    color = "#ffffff";
  } else if (iconStyle === "outline") {
    bg = "#ffffff";
    color = "#3f3f46";
    border = "1px solid #e4e4e7";
  } else if (iconStyle === "custom") {
    bg = hasBg ? customBg : accent;
    color = hasColor ? customColor : foregroundOnHex(hasBg ? customBg : accent);
  }

  if (hasBg) bg = customBg;
  if (hasColor) color = customColor;
  else color = foregroundOnHex(bg);

  if (iconStyle === "outline") {
    border = hasColor ? `1px solid ${customColor}55` : "1px solid #e4e4e7";
    if (!hasBg) bg = "#ffffff";
  }

  return {
    className: `${base} shadow-sm`,
    style: {
      backgroundColor: bg,
      color,
      ...(border ? { border } : {}),
    },
  };
}

export function defaultWhyIconBgColor(iconStyle: WhyIconStyle, accentHex: string): string {
  if (iconStyle === "dark") return "#18181b";
  if (iconStyle === "outline") return "#ffffff";
  return normalizeHex(accentHex, "#4f46e5");
}

export function defaultWhyIconColor(iconStyle: WhyIconStyle): string {
  if (iconStyle === "outline") return "#3f3f46";
  return "#ffffff";
}
