import type { CSSProperties } from "react";

/** Full-bleed absolute layer for Bg* / Frame* catalog components. */
export function absoluteFill(zIndex = 0): CSSProperties {
  return {
    position: "absolute",
    inset: 0,
    zIndex,
    pointerEvents: "none",
  };
}

export function accentOf(props: Record<string, unknown>, fallback = "#7c3aed"): string {
  return String(props.accent ?? props.color ?? props.backgroundColor ?? fallback);
}

export function textOf(props: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const v = props[key];
    if (v !== undefined && v !== null && String(v).trim()) return String(v);
  }
  return "";
}
