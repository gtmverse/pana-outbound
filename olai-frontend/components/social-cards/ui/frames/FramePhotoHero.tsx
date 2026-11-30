// @ts-nocheck
import type { ReactNode } from "react";
import CardCanvas1080 from "../canvas/CardCanvas1080";
import BgPhotoFullBleed from "../backgrounds/BgPhotoFullBleed";
import BgGradientTopWhite from "../backgrounds/BgGradientTopWhite";
import BgSolidTopCap from "../backgrounds/BgSolidTopCap";
import BgGradientBottomDark from "../backgrounds/BgGradientBottomDark";
import { DEFAULT_NETWORKING_PHOTO } from "../utils/resolvePhoto";

/** #8 Photo hero frame — crowd photo + light top wash + content column. */
export default function FramePhotoHero({
  photoSrc,
  photoFallback = DEFAULT_NETWORKING_PHOTO,
  children,
}: {
  photoSrc: string;
  photoFallback?: string | boolean;
  children: ReactNode;
}) {
  const fallback =
    photoFallback === true
      ? DEFAULT_NETWORKING_PHOTO
      : typeof photoFallback === "string"
        ? photoFallback
        : DEFAULT_NETWORKING_PHOTO;

  return (
    <CardCanvas1080>
      <BgPhotoFullBleed src={photoSrc} fallback={fallback} position="center 62%" />
      <BgSolidTopCap />
      <BgGradientTopWhite />
      <BgGradientBottomDark />
      <div
        style={{
          position: "relative",
          zIndex: 2,
          display: "flex",
          flexDirection: "column",
          height: "100%",
          padding: "56px 60px 64px",
          boxSizing: "border-box",
        }}
      >
        {children}
      </div>
    </CardCanvas1080>
  );
}
