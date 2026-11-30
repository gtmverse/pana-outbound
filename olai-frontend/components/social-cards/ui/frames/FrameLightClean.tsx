// @ts-nocheck
import type { ReactNode } from "react";
import CardCanvas1080 from "../canvas/CardCanvas1080";

/** #5 Clean white card — no photo, no gradient. */
export default function FrameLightClean({
  children,
  align = "center",
}: {
  children: ReactNode;
  align?: "left" | "center";
}) {
  return (
    <CardCanvas1080>
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          height: "100%",
          padding: "72px 64px",
          boxSizing: "border-box",
          background: "#ffffff",
          alignItems: align === "center" ? "center" : "flex-start",
          textAlign: align,
        }}
      >
        {children}
      </div>
    </CardCanvas1080>
  );
}
