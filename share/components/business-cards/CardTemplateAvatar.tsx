"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import { getNameInitial } from "@/lib/get-name-initial";
import { getAvatarToneFromSeed } from "@/lib/avatar-tone";
import { isNextImageOptimizable } from "@/lib/is-next-image-url";

export function cardDisplayInitials(displayName: string): string {
  return displayName
    .split(/\s+/)
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "?";
}

type CardTemplateAvatarProps = {
  avatarUrl?: string | null;
  displayName: string;
  sizePx: number;
  className?: string;
  imgClassName?: string;
  fallbackClassName?: string;
  fallbackStyle?: CSSProperties;
  /** @deprecated Uses initials when no photo. */
  fallback?: "initials" | "placeholder";
  placeholderSrc?: string;
};

/**
 * Card preview avatar: photo or toned initials (share app — no frontend UI deps).
 */
export function CardTemplateAvatar({
  avatarUrl,
  displayName,
  sizePx,
  className,
  imgClassName,
  fallbackClassName,
  fallbackStyle,
}: CardTemplateAvatarProps) {
  const src = avatarPhotoSrcForDisplay(avatarUrl ?? null);
  const initial = getNameInitial(displayName, null, displayName);
  const tone = getAvatarToneFromSeed(displayName);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [src]);

  const showImage = !!src && !imageError;
  const useNextImage = showImage && isNextImageOptimizable(src);
  const fontClass =
    sizePx >= 96
      ? "text-xl"
      : sizePx >= 72
        ? "text-lg"
        : sizePx >= 48
          ? "text-sm"
          : "text-xs";

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-full",
        className,
        imgClassName,
      )}
      style={{ width: sizePx, height: sizePx }}
    >
      {useNextImage ? (
        <Image
          src={src}
          alt={displayName}
          fill
          sizes={`${sizePx}px`}
          className="rounded-full object-cover"
          onError={() => setImageError(true)}
        />
      ) : showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={displayName}
          className="h-full w-full rounded-full object-cover"
          onError={() => setImageError(true)}
        />
      ) : (
        <div
          className={cn(
            "flex h-full w-full items-center justify-center rounded-full font-semibold",
            tone.bg,
            tone.text,
            fontClass,
            fallbackClassName,
          )}
          style={fallbackStyle}
        >
          {initial}
        </div>
      )}
    </div>
  );
}
