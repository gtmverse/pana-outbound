// @ts-nocheck
import LogoMarkSquare from "./LogoMarkSquare";
import { COLORS } from "../tokens";

/** #23 Brand row — light theme, optional center align. */
export default function BrandRowLight({
  eventName,
  accent,
  centered = false,
}: {
  eventName: string;
  accent: string;
  centered?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        alignSelf: centered ? "center" : "flex-start",
      }}
    >
      <LogoMarkSquare label={eventName} accent={accent} />
      <span
        style={{
          fontSize: 26,
          fontWeight: 700,
          letterSpacing: "-0.025em",
          color: COLORS.ink,
          lineHeight: 1.2,
        }}
      >
        {eventName || "Event"}
      </span>
    </div>
  );
}
