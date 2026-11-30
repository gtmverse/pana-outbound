// Vendored from olai-frontend/components/business-cards/templates/Template13.tsx by scripts/sync-card-render.sh — do not edit here.
import React, { useState, useEffect } from "react";
import { TemplateProps } from "../types";
import { DEFAULT_COLORS, paintBackground } from "../color-palettes";
import { DotPattern } from "../patterns";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { buildContactRowsFromForm } from "../buildContactRowsFromForm";
import { ContactRowValue } from "../ContactRowValue";
import CardQr from "./CardQr";
import { connectButtonLabel, saveContactLabel, showConnectAction } from "../individualCardActions";
import { bannerLogoSrc } from "@/card-render/olai/lib/cardBannerLogo";
import { LogoLink } from "./CompanyLogoMark";

const BANNER_H = 250;
/** Inner photo diameter (Popl-style larger avatar). */
const AVATAR_INNER = 112;
const AVATAR_BORDER = 4;
const AVATAR_OUTER = AVATAR_INNER + AVATAR_BORDER * 2;

const ContactRow: React.FC<{
  item: {
    icon: React.ReactNode;
    value: string;
    href?: string;
    valueMuted?: boolean;
  };
  accentBg: string;
}> = ({ item, accentBg }) => (
  <div className="flex w-full min-w-0 items-center gap-4">
    <div
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-sm"
      style={{ backgroundColor: accentBg }}
    >
      {item.icon}
    </div>
    <ContactRowValue
      href={item.href}
      value={item.value}
      valueMuted={item.valueMuted}
      className="min-w-0 flex-1 break-words text-[15px] font-medium leading-snug text-[#4b5563]"
    />
  </div>
);

export default function Template13({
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
  publicSharePage = false,
}: TemplateProps) {
  const alignCenter = contentAlignment !== "left";
  const name = form.full_name || "Your Name";
  const title = form.designation || "";
  const company = form.company_name || "";
  const bio = (form.bio || "").trim();
  const companyLogo = form.company_logo || "";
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
  }, [companyLogo]);

  useEffect(() => {
    setBadgeLogoError(false);
  }, [badgeLogoSrc]);

  const contacts = buildContactRowsFromForm(form, { includeEmptySocialLinks });
  const showLeadCta = showConnectAction(form, requireCardActions);
  const leadLabel = connectButtonLabel(form, "Connect");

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
      className={`relative flex w-[380px] flex-col overflow-hidden rounded-2xl border border-gray-300 bg-white text-left shadow-[0_1px_3px_rgba(0,0,0,0.08),0_8px_28px_rgba(0,0,0,0.06)] ${publicSharePage ? "min-h-0" : "min-h-[640px]"
        }`}
      style={{
        fontFamily:
          "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        fontSize: 16,
      }}
    >
      {/* Banner */}
      <div className="relative overflow-hidden" style={{ height: BANNER_H }}>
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
            <DotPattern id="t13-banner-dots" />
          </div>
        )}

        {/* Top-left: company logo on cover (no white circle — logo only) */}
        {form.company_logo && !logoError && (
          <LogoLink website={form.website} className="absolute left-4 top-4 z-10 max-h-[52px] max-w-[140px]">
            <img
              src={bannerLogoSrc(companyLogo)}
              alt=""
              onError={() => setLogoError(true)}
              className="h-auto max-h-[52px] w-auto max-w-[140px] object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]"
            />
          </LogoLink>
        )}

        {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
          <div className="absolute right-4 top-4 z-10 rounded-lg bg-white p-1">
            <CardQr value={qrValue} form={form} colors={colors} size={96} />
          </div>
        ) : null}

      </div>

      {/* Avatar overlap */}
      <div
        className="relative pl-5"
        style={{ height: AVATAR_INNER / 2 + AVATAR_BORDER + 8 }}
      >
        <div
          className="absolute left-5 flex items-center justify-center rounded-full border-[3px] border-white bg-white shadow-[0_4px_16px_rgba(0,0,0,0.08)]"
          style={{
            top: -(AVATAR_INNER / 2 + AVATAR_BORDER),
            width: AVATAR_OUTER,
            height: AVATAR_OUTER,
          }}
        >
          <CardTemplateAvatar
            avatarUrl={form.avatar_url}
            displayName={name}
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

      {/* Body — flat white (Popl-style), no dot overlay */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-visible bg-white px-6 pb-8 pt-0">
        <div
          className={`relative z-10 w-full ${alignCenter ? "text-center" : "text-left"}`}
        >
          {/* Name, role, company */}
          <div className="mb-4">
            <div className="flex">
              <div className="flex-1 overflow-hidden">
                <h1
                  className="mb-1 text-[26px] font-bold leading-tight tracking-tight truncate cursor-default"
                  style={{ color: colors.secondary }}
                >
                  {name}
                </h1>
                {title && (
                  <p className="mb-0.5 text-[16px] font-medium text-[#4b5563] truncate cursor-default">
                    {title}
                  </p>
                )}
                {company && (
                  <p className="text-[16px] font-medium text-[#6b7280] truncate cursor-default">{company}</p>
                )}
              </div>
            </div>
            <div
              className={`mt-4 w-full max-w-[340px] overflow-hidden ${alignCenter ? "mx-auto" : ""
                }`}
            >
              {bio ? (
                <p
                  className={`text-[14px] leading-[1.55] text-[#4b5563] line-clamp-2 cursor-default ${alignCenter ? "text-center" : "text-left"
                    }`}
                >
                  {bio}
                </p>
              ) : null}
              <div className={bio ? "mt-3 w-full" : "mt-4 w-full"}>
                <button
                  type="button"
                  onClick={() => onSaveContact?.()}
                  className="w-full rounded-full px-6 py-3.5 text-center text-[16px] font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
                  style={{ backgroundColor: colors.primary }}
                >
                  {saveContactLabel(form, "Save Contact")}
                </button>
              </div>
            </div>
          </div>

          {contacts.length > 0 ? (
            <div
              className={`mt-5 flex w-full flex-col gap-4 ${alignCenter ? "items-center" : "items-stretch"
                }`}
            >
              {contacts.map((item) => (
                <ContactRow
                  key={item.key}
                  item={item}
                  accentBg={colors.secondary}
                />
              ))}
            </div>
          ) : null}

          {showLeadCta ? (
            <div
              className={`mt-6 w-full pb-1 ${alignCenter ? "flex justify-center" : ""}`}
            >
              {leadBlock}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
