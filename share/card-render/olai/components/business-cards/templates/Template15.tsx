// Vendored from olai-frontend/components/business-cards/templates/Template15.tsx by scripts/sync-card-render.sh — do not edit here.
import React, { useState, useEffect } from "react";
import { BusinessCard, TemplateProps } from "../types";
import { DEFAULT_COLORS, paintBackground } from "../color-palettes";
import { DotPattern, DotPatternLight } from "../patterns";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { buildContactRowsFromForm } from "../buildContactRowsFromForm";
import { ContactRowValue } from "../ContactRowValue";
import { SocialLinkIcon } from "../SocialLinkIcon";
import CardQr from "./CardQr";
import { connectButtonLabel, saveContactLabel, showConnectAction } from "../individualCardActions";
import { bannerLogoSrc } from "@/card-render/olai/lib/cardBannerLogo";
import { LogoLink } from "./CompanyLogoMark";

/** Sample profile so the gallery and a blank card show every contact field. */
export const FULL_CONTACT_PREVIEW: Partial<BusinessCard> = {
  full_name: "Alex Rivera",
  designation: "Senior Product Designer",
  company_name: "Mathiverse Corp",
  location: "San Francisco, CA",
  bio: "Helping teams turn strategy into results at every event.",
  phone_country_code: "+1",
  phone_number: "(415) 555-0123",
  work_email: "alex@mathiverse.com",
  website: "mathiverse.com",
  address: "123 Innovation Drive, San Francisco",
  social_links: [
    { type: "linkedin", url: "https://linkedin.com/in/alex" },
    { type: "instagram", url: "https://instagram.com/alex" },
    { type: "twitter", url: "https://x.com/alex" },
  ],
};

const CONTACT_META = new Set([
  "department",
  "accreditations",
  "caption",
  "event",
  "hours",
  "event_date",
]);

const CONTACT_ORDER = ["phone", "email", "website", "location", "address"];

function fullContactRows(
  form: BusinessCard,
  includeEmptySocialLinks: boolean,
) {
  const rows = buildContactRowsFromForm(form, { includeEmptySocialLinks }).filter(
    (row) => !CONTACT_META.has(String(row.linkType || "").toLowerCase()),
  );
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const rank = (type: string) => {
        const order = CONTACT_ORDER.indexOf(type);
        return order === -1 ? CONTACT_ORDER.length : order;
      };
      const delta =
        rank(String(a.row.linkType || "").toLowerCase()) -
        rank(String(b.row.linkType || "").toLowerCase());
      return delta || a.index - b.index;
    })
    .map((item) => item.row);
}

const BANNER_H = 250;
/** Inner photo diameter (Popl-style larger avatar). */
const AVATAR_INNER = 112;
const AVATAR_BORDER = 4;
const AVATAR_OUTER = AVATAR_INNER + AVATAR_BORDER * 2;

function ContactRow({
  linkType,
  value,
  href,
  valueMuted,
}: {
  linkType: string;
  value: string;
  href?: string;
  valueMuted?: boolean;
}) {
  if (!value) return null;
  return (
    <div className="flex min-w-0 items-start gap-6">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center text-[#5d6481]">
        <SocialLinkIcon type={linkType} className="h-5 w-5" />
      </div>
      <ContactRowValue
        href={href}
        value={value}
        valueMuted={valueMuted}
        className="min-w-0 flex-1 break-words text-base leading-[1.44] text-[#5d6481]"
        style={{
          fontFamily: "'General Sans', system-ui, sans-serif",
          fontWeight: 500,
        }}
      />
    </div>
  );
}

export default function Template15({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  bannerImageUrl,
  contentAlignment = "left",
  onSaveContact,
  onLeadCapture,
  requireCardActions = false,
  includeEmptySocialLinks = false,
  hideQr = false,
  suppressCardQr = false,
}: TemplateProps) {
  const alignCenter = contentAlignment !== "left";
  const fullName = form.full_name || "Your Name";
  const role = form.designation || "";
  const company = form.company_name || "";
  const bio = (form.bio || "").trim();
  const contactRows = fullContactRows(form, includeEmptySocialLinks);
  const showLeadCta = showConnectAction(form, requireCardActions);
  const leadLabel = connectButtonLabel(form, "Connect");

  const logoUrl = form.company_logo;
  const badgeLogoSrc = (
    form.company_badge_logo ||
    form.company_logo ||
    ""
  ).trim();
  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [badgeLogoError, setBadgeLogoError] = useState(false);
  const showBannerImage = bannerImageUrl && !bannerError;

  useEffect(() => {
    setBannerError(false);
  }, [bannerImageUrl]);

  useEffect(() => {
    setLogoError(false);
  }, [logoUrl]);

  const roleLine = [role, company].filter(Boolean).join(" at ");

  const leadBlock = showLeadCta ? (
    <div
      className={`w-full max-w-[340px] ${alignCenter ? "mx-auto" : ""}`}
    >
      <button
        type="button"
        onClick={() => onLeadCapture?.()}
        className="w-full rounded-full border-2 bg-white px-6 py-3.5 text-center text-[16px] font-semibold shadow-sm transition-opacity hover:opacity-95"
        style={{ borderColor: colors.primary, color: colors.primary }}
      >
        {leadLabel}
      </button>
    </div>
  ) : null;

  return (
    <div
      className="relative flex min-h-[600px] w-[380px] flex-col overflow-visible rounded-2xl border border-gray-300 bg-white text-left shadow-[0_8px_32px_rgba(44,140,245,0.14),0_2px_8px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.05)]"
      style={{
        fontFamily: "'General Sans', system-ui, sans-serif",
        fontSize: 16,
      }}
    >
      {/* Banner — increased height */}
      <div className="relative overflow-hidden rounded-t-2xl" style={{ height: BANNER_H }}>
        {showBannerImage ? (
          <img
            src={bannerImageUrl}
            alt=""
            onError={() => setBannerError(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background: paintBackground(colors, "#FFFFFF", "banner") ||
                `linear-gradient(120deg, ${colors.primary} 0%, ${colors.secondary} 100%)`,
            }}
          >
            <DotPattern id="t15-banner-dots" />
          </div>
        )}

        {showBannerImage && (
          <div
            className="absolute inset-0 rounded-t-2xl"
            style={{
              background:
                "linear-gradient(120deg, rgba(18,60,200,0.55) 0%, rgba(44,140,245,0.25) 100%)",
            }}
          />
        )}

        {/* Bottom-right: workspace logo only */}
        {logoUrl && !logoError && (
          <div className="absolute bottom-3 right-[18px] flex items-center">
            <div
              className="flex h-10 items-center justify-center rounded-lg  px-2 py-1 backdrop-blur-sm"
              style={{ boxShadow: "0 2px 8px rgba(0,0,0,0.12)" }}
            >
              <LogoLink website={form.website}>
                <img
                  src={bannerLogoSrc(logoUrl)}
                  alt="Company logo"
                  onError={() => setLogoError(true)}
                  className="max-h-8 max-w-[100px] object-contain"
                />
              </LogoLink>
            </div>
          </div>
        )}
      </div>

      {/* Avatar overlap — half on banner, half on white (like Template13/14) */}
      <div
        className="relative pl-5"
        style={{ height: AVATAR_INNER / 2 + AVATAR_BORDER + 8 }}
      >
        <div
          className="absolute left-5 flex items-center justify-center rounded-full border-[3px] border-white bg-white shadow-[0_4px_16px_rgba(44,140,245,0.22)]"
          style={{
            top: -(AVATAR_INNER / 2 + AVATAR_BORDER),
            width: AVATAR_OUTER,
            height: AVATAR_OUTER,
          }}
        >
          <CardTemplateAvatar
            avatarUrl={form.avatar_url}
            displayName={fullName}
            sizePx={AVATAR_INNER}
            className="block"
            imgClassName="block"
            fallback="placeholder"
          />
          {badgeLogoSrc && !badgeLogoError && (
            <div className="absolute -bottom-0.5 -right-0.5 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-white p-0.5 shadow-md overflow-hidden">
              <img
                src={badgeLogoSrc}
                alt=""
                onError={() => setBadgeLogoError(true)}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 px-6 pb-10">
        {/* Row: Name/Role (left) + QR code (right) */}
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1 overflow-hidden">
            <h2
              className="mb-1 text-[26px] font-bold leading-tight tracking-tight truncate cursor-default"
              style={{ color: colors.secondary }}
            >
              {fullName}
            </h2>
            {roleLine && (
              <p
                className="mb-0.5 text-[16px] font-medium text-[#4b5563] line-clamp-2 cursor-default"
              >
                {roleLine}
              </p>
            )}
            {bio ? (
              <p className="mt-1 text-[14px] leading-[1.45] text-[#4b5563] line-clamp-3 cursor-default">
                {bio}
              </p>
            ) : null}
          </div>

          {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
          <div className="ml-3 shrink-0">
            <CardQr value={qrValue} form={form} colors={colors} size={128} />
          </div>
          ) : null}
        </div>

        <div className="mt-4 w-full">
          <button
            type="button"
            onClick={() => onSaveContact?.()}
            className="w-full rounded-full px-6 py-3.5 text-center text-[16px] font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
            style={{ backgroundColor: colors.primary }}
          >
            {saveContactLabel(form, "Save Contact")}
          </button>
        </div>

        {/* Contact rows — same source as Template13/14 (social_links + legacy) */}
        <div className="mt-6 flex flex-col gap-5">
          {contactRows.map((row) => (
            <ContactRow
              key={row.key}
              linkType={row.linkType}
              value={row.value}
              href={row.href}
              valueMuted={row.valueMuted}
            />
          ))}
        </div>

        {showLeadCta ? (
          <div
            className={`${contactRows.length === 0 ? "" : "mt-6 "} w-full pb-1 ${alignCenter ? "flex justify-center" : ""}`}
          >
            {leadBlock}
          </div>
        ) : null}
      </div>
    </div>
  );
}
