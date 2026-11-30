import type { ReactNode } from "react";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import { cn } from "@/lib/utils";

/** Brand slot: uploaded company logo, or the template's text mark when none is set. */
export function CompanyLogoMark({
  logo,
  plate = false,
  className,
  children,
}: {
  logo?: string | null;
  /** Light plate so a dark wordmark stays visible on a dark card. */
  plate?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const src = avatarPhotoSrcForDisplay(logo || "");
  if (!src) return <>{children}</>;
  return (
    <span
      className={cn(
        "inline-flex h-9 max-w-[168px] items-center",
        plate && "rounded-md bg-white px-2",
        className,
      )}
    >
      <img
        src={src}
        alt=""
        className="h-7 max-w-[152px] object-contain object-left"
      />
    </span>
  );
}
