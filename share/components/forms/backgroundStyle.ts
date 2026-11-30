import type { CSSProperties } from "react";

export const TRANSPARENT_SURFACE = "transparent";

export function isSurfaceTransparent(raw?: string | null): boolean {
  return (raw ?? "").trim().toLowerCase() === TRANSPARENT_SURFACE;
}

/** Detects gradients and image URLs intended for CSS `background` (not plain hex/rgb colors). */
export function isCssBackgroundImageValue(raw?: string | null): boolean {
  const v = (raw ?? "").trim();
  if (!v) return false;
  return (
    /\b(linear|radial|conic|repeating-linear|repeating-radial|repeating-conic)-gradient\s*\(/i.test(
      v
    ) || /^url\s*\(/i.test(v)
  );
}

/** Page / card surface: hex → backgroundColor; gradient/url → background. */
export function surfaceBackgroundStyles(
  raw?: string | null
): CSSProperties {
  const v = (raw ?? "").trim();
  if (!v) return {};
  if (isSurfaceTransparent(v)) {
    return { backgroundColor: "transparent" };
  }
  if (isCssBackgroundImageValue(v)) {
    return { background: v };
  }
  return { backgroundColor: v };
}

/** Tailwind fallback gray page when no custom page background is set. */
export function shouldApplyDefaultPageBackground(
  pageBg?: string | null,
  isEmbed?: boolean,
): boolean {
  const v = (pageBg ?? "").trim();
  if (isSurfaceTransparent(v) || v) return false;
  return !isEmbed;
}

/** Inline styles for the public form page wrapper. */
export function publicFormPageBackgroundStyles(
  pageBg?: string | null,
  isEmbed?: boolean,
): CSSProperties | undefined {
  const v = (pageBg ?? "").trim();
  if (v) return surfaceBackgroundStyles(v);
  if (isEmbed) return { backgroundColor: "transparent" };
  return undefined;
}

/** documentElement class toggled so html/body are not forced white behind transparent embeds. */
export const FORM_TRANSPARENT_SHELL_CLASS = "form-transparent-shell";

export function shouldUseTransparentDocumentShell(
  pageBg?: string | null,
  isEmbed?: boolean,
): boolean {
  const v = (pageBg ?? "").trim();
  if (isSurfaceTransparent(v)) return true;
  return Boolean(isEmbed && !v);
}

export function normalizeSolidHex(
  raw: string | undefined,
  fallback: string
): string {
  const v = (raw ?? "").trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return v.toLowerCase();
  if (/^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return `#${v.toLowerCase()}`;
  return fallback.startsWith("#") ? fallback : `#${fallback}`;
}
