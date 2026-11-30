// @ts-nocheck
import { COLORS } from "../tokens";

/** #25 Rounded square logo mark with event initial. */
export default function LogoMarkSquare({
  label,
  accent,
  size = 44,
}: {
  label: string;
  accent: string;
  size?: number;
}) {
  const initial = (label || "E").charAt(0).toUpperCase();
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.25),
        background: accent,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: COLORS.white,
        fontSize: Math.round(size * 0.38),
        fontWeight: 800,
        flexShrink: 0,
        boxShadow: `0 4px 16px ${accent}55`,
      }}
    >
      {initial}
    </div>
  );
}
