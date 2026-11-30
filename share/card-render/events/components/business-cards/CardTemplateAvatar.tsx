"use client";
// Vendored from frontend/components/business-cards/CardTemplateAvatar.tsx by scripts/sync-card-render.sh — do not edit here.

import type { CSSProperties } from "react";
import { cn } from "@/card-render/events/lib/utils";
import { avatarPhotoSrcForDisplay } from "@/card-render/events/lib/avatar-photo-url";
import { UserAvatar } from "@/card-render/events/components/ui/user-avatar";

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
  /** @deprecated Uses UserAvatar initials when no photo. */
  fallback?: "initials" | "placeholder";
  placeholderSrc?: string;
};

/**
 * Card preview avatar via shared UserAvatar (photo or toned initials).
 */
export function CardTemplateAvatar({
  avatarUrl,
  displayName,
  sizePx,
  className,
  imgClassName,
}: CardTemplateAvatarProps) {
  const src = avatarPhotoSrcForDisplay(avatarUrl ?? null);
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
      className={cn("shrink-0", className, imgClassName)}
      style={{ width: sizePx, height: sizePx }}
    >
      <UserAvatar
        name={displayName}
        src={src}
        toneSeed={displayName}
        className={cn("!h-full !w-full", fontClass)}
      />
    </div>
  );
}
