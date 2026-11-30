import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";
import { landingFontStack, landingFontWeightValue } from "./landing-google-fonts";
import { isHexColor } from "./landing-section-surface";

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/**
 * Beats block-level `text-*` / `sm:text-*` / `!text-*` utilities.
 * Those classes are painted on almost every layout and otherwise ignore Heading / Body size.
 */
export const LP_FONT_SIZE_CLASS = "lp-font-size";

type TypoStyle = CSSProperties & { "--lp-font-size"?: string };

const SECTION_TITLE_SIZES: Record<string, string> = {
  sm: "text-xl sm:text-xl lg:text-xl",
  md: "text-2xl sm:text-[1.75rem] lg:text-[1.75rem]",
  lg: "text-4xl sm:text-4xl lg:text-4xl",
  xl: "text-5xl sm:text-5xl lg:text-5xl",
};

const SECTION_TITLE_FONT_SIZE: Record<string, string> = {
  sm: "1.25rem",
  md: "1.75rem",
  lg: "2.25rem",
  xl: "3rem",
};

const HERO_TITLE_SIZES: Record<string, string> = {
  sm: "text-3xl sm:text-3xl lg:text-3xl leading-[1.12]",
  md: "text-[2.5rem] sm:text-[2.5rem] lg:text-[2.5rem] leading-[1.08]",
  lg: "text-[3.25rem] sm:text-[3.25rem] lg:text-[3.25rem] leading-[1.06]",
  xl: "text-6xl sm:text-6xl lg:text-6xl leading-[1.04]",
};

const HERO_TITLE_FONT_SIZE: Record<string, string> = {
  sm: "1.875rem",
  md: "2.5rem",
  lg: "3.25rem",
  xl: "3.75rem",
};

const BODY_SIZES: Record<string, string> = {
  sm: "text-sm leading-relaxed sm:text-sm lg:text-sm",
  md: "text-[15px] leading-relaxed sm:text-base lg:text-base",
  lg: "text-lg leading-relaxed sm:text-lg lg:text-lg",
};

const BODY_FONT_SIZE: Record<string, string> = {
  sm: "0.875rem",
  md: "1rem",
  lg: "1.125rem",
};

const SECTION_TITLE_DEFAULT = "text-2xl sm:text-[1.75rem] lg:text-[2rem]";
const HERO_TITLE_DEFAULT = "text-[1.75rem] sm:text-[2.25rem] lg:text-[2.75rem] leading-[1.1]";
const BODY_DEFAULT = "text-[15px] leading-relaxed sm:text-base";

const CAPTION_SIZES: Record<string, string> = {
  sm: "text-xs leading-normal",
  md: "text-[13px] leading-normal",
};

export type SectionTypographyMode = "section" | "hero" | "body-only" | "heading-only";

export type ResolvedTypography = {
  className: string;
  /** Empty unless the editor size control is set. Safe to append without changing colors. */
  sizeClassName: string;
  style?: TypoStyle;
};

function explicitSize(sizeKey: string, sizeMap: Record<string, string>, fontMap: Record<string, string>) {
  if (!sizeKey || !sizeMap[sizeKey] || !fontMap[sizeKey]) return null;
  return { sizeClass: sizeMap[sizeKey], fontSize: fontMap[sizeKey] };
}

const TEXT_ALIGNS = new Set(["left", "center", "right"]);

/** Font, alignment, and weight chosen for this block. Size and color are added by the caller. */
function blockTextChrome(
  p: Record<string, unknown>,
  weightField: "titleFontWeight" | "bodyFontWeight",
): CSSProperties {
  const style: CSSProperties = {};
  const family = landingFontStack(str(p.fontFamily));
  if (family) style.fontFamily = family;
  const align = str(p.textAlign);
  if (TEXT_ALIGNS.has(align)) style.textAlign = align as CSSProperties["textAlign"];
  const weight = landingFontWeightValue(str(p[weightField]));
  if (weight) style.fontWeight = weight;
  return style;
}

function sizeOverride(fontSize: string | undefined, extra?: CSSProperties): TypoStyle | undefined {
  const style: TypoStyle = { ...(extra || {}) };
  if (fontSize) {
    style.fontSize = fontSize;
    style["--lp-font-size"] = fontSize;
  }
  return Object.keys(style).length ? style : undefined;
}

/** Apply a chosen heading/body size on top of a layout's own classes. */
export function withTypographySize(
  typo: Pick<ResolvedTypography, "sizeClassName" | "style">,
  className: string,
  style?: CSSProperties,
): { className: string; style?: CSSProperties } {
  const nextStyle = { ...(style || {}), ...(typo.style || {}) };
  return {
    className: cn(className, typo.sizeClassName),
    style: Object.keys(nextStyle).length ? nextStyle : undefined,
  };
}

export function resolveTitleTypography(
  p: Record<string, unknown>,
  options: {
    variant?: "hero" | "section";
    defaultColorClass?: string;
    heroLayoutSize?: string;
  } = {},
): ResolvedTypography {
  const variant = options.variant ?? "section";
  const chosen = explicitSize(
    str(p.titleSize),
    variant === "hero" ? HERO_TITLE_SIZES : SECTION_TITLE_SIZES,
    variant === "hero" ? HERO_TITLE_FONT_SIZE : SECTION_TITLE_FONT_SIZE,
  );

  let sizeClass = "";
  if (chosen) {
    sizeClass = chosen.sizeClass;
  } else if (variant === "hero" && options.heroLayoutSize) {
    sizeClass = options.heroLayoutSize;
  } else if (variant === "section") {
    sizeClass = SECTION_TITLE_DEFAULT;
  } else {
    sizeClass = HERO_TITLE_DEFAULT;
  }

  const color = str(p.titleColor);
  const colorStyle = isHexColor(color) ? { color } : undefined;
  const colorClass =
    colorStyle ? "" : options.defaultColorClass ?? (variant === "hero" ? "text-white" : "text-zinc-900");
  const sizeClassName = chosen ? LP_FONT_SIZE_CLASS : "";

  return {
    className: cn("font-semibold tracking-tight", sizeClass, colorClass, sizeClassName),
    sizeClassName,
    style: sizeOverride(chosen?.fontSize, {
      ...blockTextChrome(p, "titleFontWeight"),
      ...(colorStyle || {}),
    }),
  };
}

export function resolveBodyTypography(
  p: Record<string, unknown>,
  options: {
    variant?: "hero" | "section";
    defaultColorClass?: string;
  } = {},
): ResolvedTypography {
  const variant = options.variant ?? "section";
  const chosen = explicitSize(str(p.bodySize), BODY_SIZES, BODY_FONT_SIZE);
  const sizeClass = chosen ? chosen.sizeClass : BODY_DEFAULT;

  const color = str(p.bodyColor);
  const colorStyle = isHexColor(color) ? { color } : undefined;
  const colorClass =
    colorStyle ? "" : options.defaultColorClass ?? (variant === "hero" ? "text-white/75" : "text-zinc-600");
  const sizeClassName = chosen ? LP_FONT_SIZE_CLASS : "";

  return {
    className: cn(sizeClass, colorClass, sizeClassName),
    sizeClassName,
    style: sizeOverride(chosen?.fontSize, {
      ...blockTextChrome(p, "bodyFontWeight"),
      ...(colorStyle || {}),
    }),
  };
}

export function resolveCaptionTypography(
  p: Record<string, unknown>,
  options: { defaultColorClass?: string } = {},
): { className: string; style?: CSSProperties } {
  const sizeKey = str(p.captionSize);
  const sizeClass = sizeKey && CAPTION_SIZES[sizeKey] ? CAPTION_SIZES[sizeKey] : CAPTION_SIZES.md;
  const color = str(p.captionColor);
  const colorStyle = isHexColor(color) ? { color } : undefined;
  const style = sizeOverride(undefined, {
    ...blockTextChrome(p, "bodyFontWeight"),
    ...(colorStyle || {}),
  });
  const colorClass = colorStyle ? "" : options.defaultColorClass ?? "text-zinc-500";
  return {
    className: cn(sizeClass, "font-medium", colorClass),
    style,
  };
}
