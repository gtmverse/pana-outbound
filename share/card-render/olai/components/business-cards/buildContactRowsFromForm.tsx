// Vendored from olai-frontend/components/business-cards/buildContactRowsFromForm.tsx by scripts/sync-card-render.sh — do not edit here.
import React from "react";
import { Phone, Globe, Mail, MapPin } from "lucide-react";
import type { BusinessCard } from "./types";
import { SocialLinkIcon } from "./SocialLinkIcon";
import { contactRowHref } from "./ContactRowValue";
import { CARD_META_LINK_TYPES, linkText } from "./linkDisplay";

export interface ContactRowModel {
  key: string;
  /** social_links type or legacy key (phone, website, …) — for themed icons */
  linkType: string;
  icon: React.ReactNode;
  value: string;
  /** Resolved tap/click target for public card pages. */
  href?: string;
  /** Empty URL row shown only in editor preview (muted styling in templates). */
  valueMuted?: boolean;
}

function hasLinkType(
  links: Array<{ type?: string; url?: string }> | undefined,
  t: string,
): boolean {
  const tl = t.toLowerCase();
  return (links || []).some(
    (l) => String(l.type || "other").toLowerCase() === tl,
  );
}

/**
 * Contact rows for card templates: `social_links` order first (includes phone,
 * email, website, address, location, socials), then legacy structured fields
 * when not already represented in `social_links` (public API / older cards).
 */
export function buildContactRowsFromForm(
  form: BusinessCard,
  options?: { includeEmptySocialLinks?: boolean },
): ContactRowModel[] {
  const includeEmptySocialLinks = options?.includeEmptySocialLinks ?? false;
  const links = form.social_links || [];
  const rows: ContactRowModel[] = [];
  let i = 0;

  for (const link of links) {
    const url = (link?.url || "").trim();
    if (!url && !includeEmptySocialLinks) continue;
    const st = link?.type || "other";
    // Captions, tags and dates live in social_links too; they aren't contact rows.
    if (CARD_META_LINK_TYPES.has(st.toLowerCase())) continue;
    rows.push({
      key: `sl-${i++}`,
      linkType: st,
      icon: <SocialLinkIcon type={st} className="h-5 w-5 text-white" />,
      value: url ? linkText(form, url) : "—",
      href: url ? contactRowHref(st, url) : undefined,
      valueMuted: !url,
    });
  }

  const phone = form.phone_number
    ? `${form.phone_country_code || ""} ${form.phone_number}`.trim()
    : "";
  if (phone && !hasLinkType(links, "phone")) {
    rows.push({
      key: `leg-phone-${i++}`,
      linkType: "phone",
      icon: <Phone className="h-5 w-5 text-white" />,
      value: linkText(form, phone),
      href: contactRowHref("phone", phone),
    });
  }

  const website = (form.website || "").trim();
  if (website && !hasLinkType(links, "website")) {
    rows.push({
      key: `leg-web-${i++}`,
      linkType: "website",
      icon: <Globe className="h-5 w-5 text-white" />,
      value: linkText(form, website),
      href: contactRowHref("website", website),
    });
  }

  const email = (form.work_email || "").trim();
  if (email && !hasLinkType(links, "email")) {
    rows.push({
      key: `leg-mail-${i++}`,
      linkType: "email",
      icon: <Mail className="h-5 w-5 text-white" />,
      value: linkText(form, email),
      href: contactRowHref("email", email),
    });
  }

  const location = (form.location || "").trim();
  if (location && !hasLinkType(links, "location")) {
    rows.push({
      key: `leg-loc-${i++}`,
      linkType: "location",
      icon: <MapPin className="h-5 w-5 text-white" />,
      value: location,
      href: contactRowHref("location", location),
    });
  }

  const address = (form.address || "").trim();
  if (address && !hasLinkType(links, "address")) {
    rows.push({
      key: `leg-addr-${i++}`,
      linkType: "address",
      icon: <MapPin className="h-5 w-5 text-white" />,
      value: linkText(form, address),
      href: contactRowHref("address", address),
    });
  }

  return rows;
}
