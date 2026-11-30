// @ts-nocheck
import type { ReactNode } from "react";
import { CARD_FONT, CARD_RADIUS } from "../tokens";

/** #1 Square card root — export capture target. */
export default function CardCanvas1080({ children }: { children: ReactNode }) {
  return (
    <div
      data-social-card-export
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        isolation: "isolate",
        borderRadius: CARD_RADIUS,
        fontFamily: CARD_FONT,
        boxSizing: "border-box",
      }}
    >
      {children}
    </div>
  );
}
