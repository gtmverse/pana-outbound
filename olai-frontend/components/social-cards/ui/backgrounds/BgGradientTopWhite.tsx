// @ts-nocheck
/** #11 White wash — solid white top, photo fully visible below 48%. */
export default function BgGradientTopWhite() {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 1,
        background: `linear-gradient(
          180deg,
          #ffffff 0%,
          #ffffff 18%,
          rgba(255,255,255,0.92) 28%,
          rgba(255,255,255,0.70) 36%,
          rgba(255,255,255,0.35) 44%,
          rgba(255,255,255,0.08) 50%,
          rgba(255,255,255,0) 54%
        )`,
        pointerEvents: "none",
      }}
    />
  );
}
