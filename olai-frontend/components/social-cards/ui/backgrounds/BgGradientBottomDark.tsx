// @ts-nocheck
/** #12 Very light bottom vignette for CTA contrast only. */
export default function BgGradientBottomDark() {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 1,
        background: `linear-gradient(
          0deg,
          rgba(15,23,42,0.18) 0%,
          rgba(15,23,42,0.06) 12%,
          transparent 28%
        )`,
        pointerEvents: "none",
      }}
    />
  );
}
