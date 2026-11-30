import { isHexColor, normalizeHex } from "./landing-section-surface";

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** WCAG relative luminance for #RRGGBB hex colors. */
export function hexRelativeLuminance(hex: string): number {
  const n = hex.replace("#", "");
  if (n.length !== 6) return 0;
  const channel = (i: number) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export type HeroTone = "dark" | "light";

export function resolveHeroTone(
  p: Record<string, unknown>,
  layoutId: string,
  variant: string,
): HeroTone {
  if (variant === "image") return "dark";
  if (variant === "gradient") {
    const from = normalizeHex(p.gradientFrom, "#0f172a");
    const via = normalizeHex(p.gradientVia, "#4c1d95");
    const to = normalizeHex(p.gradientTo, "#312e81");
    const avg =
      (hexRelativeLuminance(from) + hexRelativeLuminance(via) + hexRelativeLuminance(to)) / 3;
    return avg > 0.55 ? "light" : "dark";
  }
  if (variant === "solid") {
    const hex = normalizeHex(
      p.solidColor,
      layoutId === "meeting_accelerator"
        ? "#000D21"
        : layoutId === "booth_traffic"
          ? "#0A1A1A"
          : layoutId === "speaker_spotlight"
            ? "#F3EFFF"
            : layoutId === "product_launch_hub"
              ? "#FBF9F7"
              : layoutId === "giveaway_focused"
                ? "#FFF0F5"
                : layoutId === "conference_summit"
                  ? "#0A0A12"
                  : layoutId === "executive_dinner"
                    ? "#0D2818"
                    : layoutId === "workshop_training"
                      ? "#F0F7FF"
                      : layoutId === "community_meetup"
                        ? "#FFF5F2"
                        : layoutId === "aurora_spotlight"
                          ? "#07060d"
                          : layoutId === "editorial_split"
                            ? "#faf7f2"
                            : layoutId === "bento_showcase"
                              ? "#f4f4f6"
                              : "#0f172a",
    );
    return hexRelativeLuminance(hex) > 0.55 ? "light" : "dark";
  }
  return "dark";
}

export type HeroSecondaryBtnStyle = "auto" | "outline" | "ghost";

export function resolveHeroSecondaryBtnClass(
  tone: HeroTone,
  style: HeroSecondaryBtnStyle,
): string {
  const resolved = style === "auto" ? (tone === "light" ? "outline-light" : "outline-dark") : style;
  if (resolved === "outline-light") {
    return "inline-flex items-center justify-center rounded-xl border border-zinc-300/90 bg-white px-6 py-2.5 text-sm font-medium text-zinc-800 shadow-sm transition-all duration-200 hover:border-zinc-400 hover:bg-zinc-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300";
  }
  if (resolved === "ghost") {
    return tone === "light"
      ? "inline-flex items-center justify-center rounded-xl px-6 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300"
      : "inline-flex items-center justify-center rounded-xl px-6 py-2.5 text-sm font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30";
  }
  return "inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/10 px-6 py-2.5 text-sm font-medium text-white backdrop-blur-md transition-all duration-200 hover:border-white/40 hover:bg-white/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30";
}

export function resolveHeroPrimaryBtnColor(
  p: Record<string, unknown>,
  accentHex: string,
): string {
  const custom = str(p.primaryCtaColor);
  return isHexColor(custom) ? custom : normalizeHex(accentHex, "#4f46e5");
}

/** Optional custom color for secondary CTA text / border. */
export function resolveHeroSecondaryBtnColor(p: Record<string, unknown>): string | undefined {
  const custom = str(p.secondaryCtaColor);
  return isHexColor(custom) ? custom : undefined;
}

/** Optional secondary CTA fill — hex or `"transparent"`. */
export function resolveHeroSecondaryBtnBg(p: Record<string, unknown>): string | undefined {
  const custom = str(p.secondaryCtaBg);
  if (custom === "transparent") return "transparent";
  return isHexColor(custom) ? custom : undefined;
}

const HERO_DEFAULT_VARIANT: Record<string, "image" | "solid" | "gradient"> = {
  full_bleed_image: "image",
  executive_dinner: "image",
  saas_conference: "image",
  meeting_accelerator: "solid",
  booth_traffic: "solid",
  speaker_spotlight: "solid",
  product_launch_hub: "solid",
  giveaway_focused: "solid",
  conference_summit: "solid",
  workshop_training: "solid",
  community_meetup: "solid",
  minimal_headline: "solid",
  aurora_spotlight: "solid",
  editorial_split: "solid",
  bento_showcase: "solid",
};

/** Layouts whose built-in paint should stay until the user picks another style. */
const HERO_DESIGNED_VARIANT: Record<string, "image" | "solid"> = {
  speaker_spotlight: "solid",
  product_launch_hub: "solid",
  giveaway_focused: "solid",
  conference_summit: "solid",
  workshop_training: "solid",
  community_meetup: "solid",
  executive_dinner: "image",
  saas_conference: "image",
  aurora_spotlight: "solid",
  editorial_split: "solid",
  bento_showcase: "solid",
};

export function resolveHeroVariant(
  layoutId: string,
  p: Record<string, unknown>,
): string {
  const chosen = str(p.variant);
  if (chosen === "image" || chosen === "solid" || chosen === "gradient") return chosen;
  return HERO_DEFAULT_VARIANT[layoutId] ?? "gradient";
}

export function heroKeepsDesignedBackground(layoutId: string, variant: string): boolean {
  return HERO_DESIGNED_VARIANT[layoutId] === variant;
}

const SPLIT_HERO_LAYOUTS = new Set([
  "split_image_right",
  "meeting_accelerator",
  "booth_traffic",
  "speaker_spotlight",
  "product_launch_hub",
  "giveaway_focused",
  "conference_summit",
  "workshop_training",
  "community_meetup",
  "editorial_split",
  "bento_showcase",
]);

export function isSplitHeroLayout(layoutId: string): boolean {
  return SPLIT_HERO_LAYOUTS.has(layoutId);
}

/**
 * Photo in the split/booth column.
 * Pages saved before this field existed stored that image on `backgroundImageUrl`.
 */
export function heroSideImageProp(p: Record<string, unknown>): unknown {
  return p.sideImageUrl != null ? p.sideImageUrl : p.backgroundImageUrl;
}
