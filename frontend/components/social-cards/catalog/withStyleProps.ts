import type { CSSProperties } from "react";

const STYLE_KEYS: (keyof CSSProperties)[] = [
  "fontSize",
  "fontWeight",
  "fontFamily",
  "fontStyle",
  "color",
  "letterSpacing",
  "lineHeight",
  "textAlign",
  "textTransform",
  "opacity",
  "padding",
  "margin",
  "marginTop",
  "marginBottom",
  "maxWidth",
  "width",
  "height",
  "minHeight",
  "backgroundColor",
  "borderRadius",
  "alignSelf",
  "flex",
  "zIndex",
  "top",
  "right",
  "bottom",
  "left",
  "position",
  "boxShadow",
  "border",
];

/** Merge JSON props into inline CSS for PNG-export-safe components. */
export function withStyleProps(
  defaults: CSSProperties,
  props: Record<string, unknown> = {},
): CSSProperties {
  const override: CSSProperties = {};
  for (const key of STYLE_KEYS) {
    if (props[key] !== undefined && props[key] !== null) {
      (override as Record<string, unknown>)[key] = props[key];
    }
  }
  return { ...defaults, ...override };
}

/** Map AI fontFamily shorthand to web-safe stacks. */
export function resolveFontFamily(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const v = value.trim().toLowerCase();
  if (v === "serif") return "Georgia, 'Times New Roman', serif";
  if (v === "mono") return "'JetBrains Mono', ui-monospace, monospace";
  if (v === "display") return "Syne, ui-sans-serif, system-ui, sans-serif";
  if (v === "sans") return "Inter, ui-sans-serif, system-ui, sans-serif";
  return value;
}
