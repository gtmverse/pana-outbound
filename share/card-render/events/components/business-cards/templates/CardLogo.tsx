// Vendored from frontend/components/business-cards/templates/CardLogo.tsx by scripts/sync-card-render.sh — do not edit here.
import { useEffect, useState, type ReactNode } from "react";
import { avatarPhotoSrcForDisplay } from "@/card-render/events/lib/avatar-photo-url";
import { cn } from "@/card-render/events/lib/utils";
import { logoForBanner } from "../color-palettes";
import type { BusinessCard } from "../types";

function websiteHref(url: string) {
  const value = url.trim();
  if (!value) return "";
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** "Designer · Acme" — the company sits with the role, not beside the logo. */
export function roleWithCompany(form: Pick<BusinessCard, "designation" | "company_name">) {
  return [form.designation?.trim(), form.company_name?.trim()].filter(Boolean).join(" · ");
}

/**
 * Company logo shown at the top of every card (the uploaded logo, or the
 * product's Pana wordmark by default). Opens the company website when set.
 * `base` is the colour behind the logo so the default wordmark turns white on dark.
 */
export function CardLogo({
  form,
  base,
  className,
  imgClassName,
}: {
  form: Pick<BusinessCard, "company_logo" | "company_name" | "website">;
  base?: string;
  className?: string;
  imgClassName?: string;
}) {
  const raw = avatarPhotoSrcForDisplay(form.company_logo || "");
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [raw]);
  if (!raw || failed) return null;

  const company = form.company_name?.trim() || "";
  const img = (
    <img
      src={base ? logoForBanner(raw, base) : raw}
      alt={company ? `${company} logo` : "Company logo"}
      onError={() => setFailed(true)}
      className={cn("block h-7 w-auto max-w-[140px] object-contain object-left", imgClassName)}
    />
  );
  const href = websiteHref(form.website || "");
  if (!href) return <span className={cn("inline-flex shrink-0", className)}>{img}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={company ? `Visit ${company}` : "Visit website"}
      onClick={(event) => event.stopPropagation()}
      className={cn("inline-flex shrink-0 transition-opacity hover:opacity-80", className)}
    >
      {img}
    </a>
  );
}

/**
 * Brand slot: the company logo (or the Pana wordmark), else the template's own mark.
 * `base` is the colour behind it; `plate` marks a dark card when no colour is known.
 */
export function CompanyLogoMark({
  logo,
  website,
  base,
  plate = false,
  className,
  children,
}: {
  logo?: string | null;
  website?: string | null;
  base?: string;
  plate?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const raw = avatarPhotoSrcForDisplay(logo || "");
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [raw]);
  if (!raw || failed) return <>{children ?? null}</>;
  const behind = base || (plate ? "#000000" : "");
  const img = (
    <img
      src={behind ? logoForBanner(raw, behind) : raw}
      alt="Company logo"
      onError={() => setFailed(true)}
      className="h-7 max-w-[152px] object-contain object-left"
    />
  );
  const href = websiteHref(website || "");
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
