/**
 * Hero height presets, shared by every hero layout (standard, premium and template heroes).
 * Keep this file identical in frontend/ and share/.
 *
 * "large" is the stored value for Standard (older pages saved it before Tall/Full existed).
 */
export const HERO_HEIGHT_OPTIONS = [
  { value: "compact", label: "Compact" },
  { value: "large", label: "Standard" },
  { value: "tall", label: "Tall" },
  { value: "full", label: "Full screen" },
] as const;

export function heroHeightValue(p: Record<string, unknown> | null | undefined): string {
  const v = String(p?.minHeight ?? "").trim();
  return v === "compact" || v === "tall" || v === "full" ? v : "large";
}

/** Min-height classes for the hero's outer shell. */
export function heroMinHeightClass(p: Record<string, unknown> | null | undefined): string {
  switch (heroHeightValue(p)) {
    case "compact":
      return "min-h-[420px]";
    case "tall":
      return "min-h-[640px] sm:min-h-[max(720px,88vh)]";
    case "full":
      return "min-h-[max(600px,100svh)]";
    default:
      return "min-h-[600px] sm:min-h-[720px]";
  }
}
