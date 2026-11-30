// Vendored from olai-frontend/components/ui/user-avatar.tsx by scripts/sync-card-render.sh — do not edit here.
import * as React from "react";
import Image from "next/image";
import { Avatar, AvatarFallback, AvatarImage } from "@/card-render/olai/components/ui/avatar";
import { cn } from "@/card-render/olai/lib/utils";
import { getNameInitial } from "@/card-render/olai/lib/get-name-initial";
import { getAvatarToneFromSeed } from "@/card-render/olai/lib/avatar-tone";
import { avatarPhotoSrcForDisplay } from "@/card-render/olai/lib/avatar-photo-url";
import { isNextImageOptimizable } from "@/card-render/olai/lib/is-next-image-url";

const sizeStyles = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-7 w-7 text-xs",
  md: "h-8 w-8 text-xs",
  lg: "h-10 w-10 text-sm",
  xl: "h-12 w-12 text-base",
  "2xl": "h-16 w-16 text-xl",
} as const;

export type UserAvatarProps = {
  /** Display name — first + last initial, or first two letters for a single word. */
  name?: string | null;
  /** Work email (or any email); used for initial when `name` is empty (local part before @). */
  email?: string | null;
  /** Optional separate seed for background/text hue (e.g. include email for stable color). */
  toneSeed?: string | null;
  src?: string | null;
  alt?: string;
  size?: keyof typeof sizeStyles;
  /** Sidebar user chip uses slightly rounded squares. */
  rounded?: "full" | "lg";
  className?: string;
};

/**
 * User avatar: optional photo, otherwise light *-50 circle + dark initials (tone from name seed).
 */
export const UserAvatar = React.forwardRef<
  React.ElementRef<typeof Avatar>,
  UserAvatarProps
>(
  (
    {
      name,
      email,
      toneSeed,
      src,
      alt,
      size = "md",
      rounded = "full",
      className,
    },
    ref,
  ) => {
    const initial = getNameInitial(name, email, toneSeed);
    const roundClass = rounded === "lg" ? "rounded-lg" : "rounded-full";
    const resolvedAlt = alt ?? name ?? "User";
    const tone = getAvatarToneFromSeed(
      toneSeed ?? name ?? alt ?? "",
    );

    const [imageError, setImageError] = React.useState(false);
    const photoSrc = avatarPhotoSrcForDisplay(src);

    React.useEffect(() => {
      setImageError(false);
    }, [photoSrc]);

    const showImage = !!photoSrc && !imageError;
    const useNextImage = showImage && isNextImageOptimizable(photoSrc);

    return (
      <Avatar
        key={photoSrc || `fallback-${initial}`}
        ref={ref}
        className={cn(sizeStyles[size], roundClass, "bg-transparent", className)}
      >
        {useNextImage ? (
          <Image
            src={photoSrc}
            alt={resolvedAlt}
            fill
            sizes="64px"
            className={cn(roundClass, "object-cover")}
            onError={() => setImageError(true)}
          />
        ) : showImage ? (
          <AvatarImage
            src={photoSrc}
            alt={resolvedAlt}
            className="object-cover bg-transparent"
            onError={() => setImageError(true)}
          />
        ) : (
          <AvatarFallback
            className={cn(
              roundClass,
              "font-semibold",
              tone.bg,
              tone.text,
            )}
          >
            {initial}
          </AvatarFallback>
        )}
      </Avatar>
    );
  },
);
UserAvatar.displayName = "UserAvatar";
