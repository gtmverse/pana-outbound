// Vendored from olai-frontend/components/business-cards/templates/Template18.tsx by scripts/sync-card-render.sh — do not edit here.
import React, { useState, useEffect } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { TemplateProps } from "../types";
import { DEFAULT_COLORS, paintBackground } from "../color-palettes";
import { DotPattern, CrosshatchPattern } from "../patterns";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { buildContactRowsFromForm } from "../buildContactRowsFromForm";
import { ContactRowValue } from "../ContactRowValue";
import { SocialLinkIcon } from "../SocialLinkIcon";

export default function Template18({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  bannerImageUrl,
  includeEmptySocialLinks = false,
  hideQr = false,
}: TemplateProps) {
  const name = form.full_name || "Your Name";
  const title = form.designation || "";
  const company = form.company_name || "";
  const contactRows = buildContactRowsFromForm(form, { includeEmptySocialLinks });
  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const showBannerImage = bannerImageUrl && !bannerError;

  useEffect(() => {
    setBannerError(false);
  }, [bannerImageUrl]);

  useEffect(() => {
    setLogoError(false);
  }, [form.company_logo]);

  return (
    <div
      className={`relative text-left flex w-[600px] flex-col overflow-hidden border border-gray-800 shadow-xl ${showBannerImage ? "" : "min-h-[380px] rounded-[33px]"
        }`}
      style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: 16 }}
    >
      {showBannerImage && (
        <div className="relative z-30 h-24 w-full shrink-0 overflow-hidden rounded-t-lg border-b border-gray-700">
          <img
            src={bannerImageUrl}
            alt=""
            onError={() => setBannerError(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
      )}
      <div
        className={`relative min-h-[380px] w-full overflow-hidden ${showBannerImage ? "rounded-b-lg" : "rounded-lg"
          }`}
      >
        {/* Left: Dark panel */}
        <div
          className="absolute left-0 top-0 h-full w-[50%] overflow-hidden"
          style={{
            background:
              paintBackground(colors, "#0f0f0f", "vertical") ||
              `linear-gradient(180deg, ${colors.primary} 0%, ${colors.secondary} 100%)`,
          }}
        >
          <DotPattern id="t18-left-dots" />
          {/* Avatar */}
          <div className="absolute left-6 top-6">
            <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-amber-400/40">
              <CardTemplateAvatar
                avatarUrl={form.avatar_url}
                displayName={name}
                sizePx={80}
                className="h-full w-full"
                imgClassName="h-full w-full"
                fallbackClassName="text-xl text-amber-100"
                fallbackStyle={{ background: "rgba(251, 191, 36, 0.25)" }}
              />
            </div>
          </div>

          {/* QR Code */}
          <div className="absolute bottom-6 left-8 flex flex-col items-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center">
              <QRCodeCanvas
                value={qrValue}
                size={68}
                level="M"
                fgColor="#fbbf24"
                bgColor="transparent"
              />
            </div>
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
              Scan
            </span>
          </div>

          {/* Company logo */}
          {form.company_logo && !logoError && (
            <div className="absolute right-4 top-4">
              <img
                src={form.company_logo}
                alt=""
                onError={() => setLogoError(true)}
                className="max-h-10 max-w-[80px] object-contain"
              />
            </div>
          )}
        </div>

        {/* Right: Yellow accent panel */}
        <div
          className="absolute right-0 top-0 flex h-full w-[50%] flex-col justify-center px-8 py-6 overflow-hidden"
          style={{ backgroundColor: colors.tertiary }}
        >
          <CrosshatchPattern id="t18-right-cross" />
          <div className="relative z-10">
            <h1
              className="mb-1 text-2xl font-bold tracking-tight"
              style={{ color: colors.primary }}
            >
              {name}
            </h1>
            {title && (
              <p
                className="mb-0.5 text-sm font-semibold"
                style={{ color: colors.secondary }}
              >
                {title}
              </p>
            )}
            {company && (
              <p
                className="mb-4 text-sm font-medium"
                style={{ color: colors.secondary }}
              >
                {company}
              </p>
            )}
            <div className="flex min-w-0 flex-col gap-2">
              {contactRows.map((row) => (
                <div key={row.key} className="flex min-w-0 items-start gap-2">
                  <span
                    className="mt-0.5 shrink-0"
                    style={{ color: colors.primary }}
                  >
                    <SocialLinkIcon type={row.linkType} className="h-4 w-4" />
                  </span>
                  <ContactRowValue
                    href={row.href}
                    value={row.value}
                    valueMuted={row.valueMuted}
                    className="min-w-0 break-words text-sm font-medium"
                    style={{ color: colors.secondary }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
