// @ts-nocheck
import type { ReactNode } from "react";
import CardCanvas1080 from "../canvas/CardCanvas1080";

/** Soft accent gradient — no photo. */
export default function FrameLightGradient({
  children,
  accent,
  align = "center",
}: {
  children: ReactNode;
  accent: string;
  align?: "left" | "center";
}) {
  return (
    <CardCanvas1080>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(145deg, #ffffff 0%, #f8fafc 40%, ${accent}18 100%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          right: -80,
          bottom: -80,
          width: 400,
          height: 400,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accent}33 0%, transparent 70%)`,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          height: "100%",
          padding: "72px 64px",
          boxSizing: "border-box",
          alignItems: align === "center" ? "center" : "flex-start",
          textAlign: align,
        }}
      >
        {children}
      </div>
    </CardCanvas1080>
  );
}
