// Vendored from olai-frontend/components/business-cards/templates/Template16.tsx by scripts/sync-card-render.sh — do not edit here.
import React, { useState, useEffect } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { TemplateProps } from "../types";
import { DEFAULT_COLORS, paintBackground } from "../color-palettes";
import { buildContactRowsFromForm } from "../buildContactRowsFromForm";
import { ContactRowValue } from "../ContactRowValue";
import { SocialLinkIcon } from "../SocialLinkIcon";

const GOLD_QR = "#d2994b";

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
  return (
    <div className="flex w-full items-center gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-black bg-white/10 text-black">
        <SocialLinkIcon type={linkType} className="h-4 w-4" />
      </div>
      <ContactRowValue
        href={href}
        value={value}
        valueMuted={valueMuted}
        className="min-w-0 flex-1 break-words text-sm font-medium leading-tight text-black"
      />
    </div>
  );
}

export default function Template16({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  bannerImageUrl,
  includeEmptySocialLinks = false,
  hideQr = false,
}: TemplateProps) {
  const holderName = form.full_name || "Your Name";
  const jobTitle = form.designation || "";
  const brandName = form.company_name || "";
  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const showBannerImage = bannerImageUrl && !bannerError;

  const contacts = buildContactRowsFromForm(form, { includeEmptySocialLinks });
  const painted = paintBackground(colors, "#FEF3C7", "metal");
  const goldFill = painted
    ? { background: painted }
    : {
        backgroundImage:
          "linear-gradient(0deg, #a26e3f 0%, #fcc165 27.9%, #c08647 54.8%, #d2994b 84.6%)",
      };

  useEffect(() => {
    setBannerError(false);
  }, [bannerImageUrl]);

  useEffect(() => {
    setLogoError(false);
  }, [form.company_logo]);

  return (
    <div
      className={`relative text-left flex w-[600px] flex-col overflow-hidden bg-[#1b1b1b] font-sans shadow-[0px_6px_48px_0px_rgba(151,151,151,0.08)] ${showBannerImage ? "" : "min-h-[380px] rounded-[43px]"
        }`}
    >
      {showBannerImage && (
        <div className="relative z-30 h-24 w-full shrink-0 overflow-hidden rounded-t-lg">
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
        {/* Left gold panel */}
        <div
          className="absolute top-1/2 left-0 -translate-y-1/2 rotate-180 w-[334px] h-[380px] rounded-l-[63px] pointer-events-none"
          style={goldFill}
        />

        {/* Dark radial vignette overlay */}
        <div
          className="absolute top-1/2 left-0 -translate-y-1/2 w-[600px] h-[380px] pointer-events-none"
          style={{
            background:
              "radial-gradient(ellipse at 100% 50%, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0) 60%)",
          }}
        />

        {/* Content area */}
        <div className="relative z-10 flex-1 flex items-stretch pt-8 pb-8 pl-8 pr-[72px]">
          {/* Left column: name, title, contacts */}
          <div className="flex-1 flex flex-col justify-between overflow-hidden max-w-[400px]">
            <div className="flex flex-col gap-1.5 mb-2">
              <p className="m-0 font-semibold text-4xl leading-tight text-black whitespace-nowrap overflow-hidden text-ellipsis">
                {holderName}
              </p>
              <p className="m-0 font-normal text-[17px] leading-tight text-black whitespace-nowrap overflow-hidden text-ellipsis">
                {jobTitle}
              </p>
            </div>

            <div className="flex flex-col gap-3.5">
              {contacts.map((c) => (
                <ContactRow
                  key={c.key}
                  linkType={c.linkType}
                  value={c.value}
                  href={c.href}
                  valueMuted={c.valueMuted}
                />
              ))}
            </div>
          </div>

          {/* Logo + brand name */}
          <div className="flex flex-col items-center gap-0.5">
            {form.company_logo && !logoError && (
              <div className="w-16 h-[66px] relative overflow-hidden flex items-center justify-center">
                <img
                  src={form.company_logo}
                  alt="Brand logo"
                  onError={() => setLogoError(true)}
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            )}
            <p
              className="m-0 font-medium text-center text-[21px] leading-[1.04] break-words max-w-[140px] bg-clip-text text-transparent"
              style={{
                backgroundImage:
                  "linear-gradient(0deg, #a26e3f 0%, #fcc165 27.9%, #c08647 54.8%, #d2994b 84.6%)",
              }}
            >
              {brandName}
            </p>
          </div>
        </div>

        {/* Golden QR code - bottom right */}
        <div
          className="absolute bottom-5 right-24 w-[88px] h-[88px] flex items-center justify-center rounded-xl overflow-hidden"
          // style={{
          //   background:
          //     "radial-gradient(at 100% 50%, rgba(0, 0, 0, 0.9) 0%, rgba(0, 0, 0, 0) 60%)",
          // }}
        >
          <QRCodeCanvas
            value={qrValue}
            size={80}
            level="M"
            fgColor={GOLD_QR}
            bgColor="transparent"
          />
        </div>

        {/* Right-edge gold strip — height matches card so it stays within rounded corners */}
        <div
          className="absolute top-0 right-0 w-3 h-full rounded-l-[190px] pointer-events-none"
          style={goldFill}
        />
      </div>
    </div>
  );
}
