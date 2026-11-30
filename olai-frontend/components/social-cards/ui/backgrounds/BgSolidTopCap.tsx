// @ts-nocheck
/** Solid white cap on top 45% — blocks any bad image text from bleeding through. */
export default function BgSolidTopCap() {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: "46%",
        zIndex: 1,
        background: "linear-gradient(180deg, #ffffff 0%, #ffffff 78%, rgba(255,255,255,0) 100%)",
        pointerEvents: "none",
      }}
    />
  );
}
