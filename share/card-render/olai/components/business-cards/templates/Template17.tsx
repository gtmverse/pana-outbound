// Vendored from olai-frontend/components/business-cards/templates/Template17.tsx by scripts/sync-card-render.sh — do not edit here.
import React, { useState, useEffect } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { TemplateProps } from "../types";
import { DEFAULT_COLORS, paintBackground } from "../color-palettes";
import { HexagonPattern } from "../patterns";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { buildContactRowsFromForm } from "../buildContactRowsFromForm";
import { ContactRowValue } from "../ContactRowValue";
import { SocialLinkIcon } from "../SocialLinkIcon";

export default function Template17({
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
      className={`relative flex w-[600px] flex-col overflow-hidden border border-gray-700 shadow-xl ${showBannerImage ? "" : "min-h-[380px] rounded-[33px]"
        }`}
      style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: 16 }}
    >
      {showBannerImage && (
        <div className="relative z-30 h-24 w-full shrink-0 overflow-hidden rounded-t-lg border-b border-white/10">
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
        {/* Full dark background with gradient */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{
            background:
              paintBackground(colors, "#0f172a", "diagonal") ||
              `linear-gradient(135deg, ${colors.primary} 0%, ${colors.secondary} 100%)`,
          }}
        >
          <HexagonPattern id="t17-hex" />
          {/* Left: Avatar + Name block */}
          <div className="absolute left-8 top-1/2 flex -translate-y-1/2 items-center gap-6">
            <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white/20">
              <CardTemplateAvatar
                avatarUrl={form.avatar_url}
                displayName={name}
                sizePx={96}
                className="h-full w-full"
                imgClassName="h-full w-full"
                fallbackClassName="text-2xl text-white"
                fallbackStyle={{ background: "rgba(255,255,255,0.18)" }}
              />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">{name}</h1>
              {title && (
                <p className="text-sm font-medium text-white/80">{title}</p>
              )}
              {company && <p className="text-sm text-white/60">{company}</p>}
            </div>
          </div>

          {/* Right: Contact info + QR */}
          <div className="absolute right-8 top-1/2 flex -translate-y-1/2 flex-col items-end gap-4">
            <div className="flex max-w-[260px] flex-col gap-3 text-right break-words">
              {contactRows.map((row) => (
                <div
                  key={row.key}
                  className="flex items-start justify-end gap-2 text-sm font-medium text-white/90"
                >
                  <ContactRowValue
                    href={row.href}
                    value={row.value}
                    valueMuted={row.valueMuted}
                    className="min-w-0 flex-1 break-words text-white/90"
                  />
                  <span className="mt-0.5 shrink-0 text-white/80">
                    <SocialLinkIcon type={row.linkType} className="h-4 w-4" />
                  </span>
                </div>
              ))}
            </div>
            <div className="flex flex-col items-center gap-1">
              <div className="flex h-16 w-16 items-center justify-center">
                <QRCodeCanvas
                  value={qrValue}
                  size={56}
                  level="M"
                  fgColor="#ffffff"
                  bgColor="transparent"
                />
              </div>
              <span className="text-xs font-medium uppercase tracking-wider text-white/70">
                Scan
              </span>
            </div>
          </div>

          {/* Company logo top-right */}
          {form.company_logo && !logoError && (
            <div className="absolute right-8 top-6">
              <img
                src={form.company_logo}
                alt=""
                onError={() => setLogoError(true)}
                className="max-h-10 max-w-[100px] object-contain "
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
