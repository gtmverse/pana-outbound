// Vendored from olai-frontend/components/business-cards/templates/CompanyLogoMark.tsx by scripts/sync-card-render.sh — do not edit here.
import { useEffect, useState, type ReactNode } from "react";
import { avatarPhotoSrcForDisplay } from "@/card-render/olai/lib/avatar-photo-url";
import { bannerLogoSrc } from "@/card-render/olai/lib/cardBannerLogo";
import { cn } from "@/card-render/olai/lib/utils";

function websiteHref(url?: string | null) {
  const value = (url || "").trim();
  if (!value) return "";
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** "Designer · Acme" — the company sits with the role, not beside the logo. */
export function roleWithCompany(form: { designation?: string | null; company_name?: string | null }) {
  return [form.designation?.trim(), form.company_name?.trim()].filter(Boolean).join(" · ");
}

/** Wraps a logo so it opens the company website (plain box when there is none). */
export function LogoLink({
  website,
  className,
  children,
}: {
  website?: string | null;
  className?: string;
  children: ReactNode;
}) {
  const href = websiteHref(website);
  if (!href) return <div className={className}>{children}</div>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Visit website"
      onClick={(event) => event.stopPropagation()}
      className={cn("block transition-opacity hover:opacity-80", className)}
    >
      {children}
    </a>
  );
}

/**
 * Brand slot: uploaded company logo (or the Pana Olai wordmark), else the
 * template's own mark. Opens the company website when one is set.
 */
export function CompanyLogoMark({
  logo,
  website,
  plate = false,
  className,
  children,
}: {
  logo?: string | null;
  website?: string | null;
  /** Dark card: the default Pana wordmark switches to its white version (no backing box). */
  plate?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const src = avatarPhotoSrcForDisplay(plate ? bannerLogoSrc(logo) : logo || "");
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <>{children ?? null}</>;
  const img = (
    <img
      src={src}
      alt="Company logo"
      onError={() => setFailed(true)}
      className="h-7 max-w-[152px] object-contain object-left"
    />
  );
  const href = websiteHref(website);
  const box = cn("inline-flex h-9 max-w-[168px] items-center", className);
  if (!href) return <span className={box}>{img}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Visit website"
      onClick={(event) => event.stopPropagation()}
      className={cn(box, "transition-opacity hover:opacity-80")}
    >
      {img}
    </a>
  );
}
