// Vendored from olai-frontend/components/business-cards/templates/ProfileCoverCard.tsx by scripts/sync-card-render.sh — do not edit here.
import { Download, ExternalLink } from "lucide-react";
import type { BusinessCard, TemplateProps } from "../types";
import { DEFAULT_COLORS, hasCustomShell, mixHex, shellBackground, shellFlat } from "../color-palettes";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { SocialLinkIcon } from "../SocialLinkIcon";
import CardQr from "./CardQr";

const SKIP_TYPES = new Set([
  "department",
  "accreditations",
  "phone",
  "address",
  "location",
  "caption",
]);

const SOCIAL_COLOR: Record<string, string> = {
  facebook: "#1877F2",
  instagram: "#E4405F",
  linkedin: "#0A66C2",
  youtube: "#FF0000",
  twitter: "#111111",
  paypal: "#003087",
  github: "#181717",
  whatsapp: "#25D366",
  tiktok: "#111111",
  telegram: "#229ED9",
  discord: "#5865F2",
  snapchat: "#111111",
  calendly: "#006BFF",
};

function socialRows(form: BusinessCard) {
  return (form.social_links || [])
    .filter((row) => {
      const type = String(row.type || "").toLowerCase();
      return Boolean(row.url?.trim()) && !SKIP_TYPES.has(type);
    })
    .slice(0, 8);
}

export function ProfileCoverCard({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  bannerImageUrl,
  onSaveContact,
  onLeadCapture,
  hideQr = false,
  suppressCardQr = false,
}: TemplateProps) {
  const name = form.full_name || "Your Name";
  const title = (form.designation || "").trim();
  const company = (form.company_name || "").trim();
  const bio = (form.bio || "").trim();
  const logo = (form.company_logo || "").trim();
  const cover = (bannerImageUrl || form.banner_image_url || "").trim();
  const icons = socialRows(form);
  const showQr = !hideQr && !suppressCardQr && Boolean((qrValue || "").trim());
  const accent = colors.tertiary || "#D4F34A";

  return (
    <div
      className="flex w-[380px] flex-col overflow-hidden pb-4"
      style={{
        background: shellBackground(colors, "#111111"),
        fontFamily: "'General Sans', system-ui, sans-serif",
        minHeight: 920,
      }}
    >
      <div className="relative h-[248px] w-full shrink-0 overflow-hidden">
        {cover ? (
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: hasCustomShell(colors, "#111111")
                ? `linear-gradient(165deg, ${mixHex(shellFlat(colors, "#111111"), "#ffffff", 0.28)} 0%, ${shellFlat(colors, "#111111")} 38%, ${mixHex(shellFlat(colors, "#111111"), "#000000", 0.45)} 100%)`
                : "linear-gradient(165deg, #5c5348 0%, #2a2622 38%, #141414 100%)",
            }}
          />
        )}
        <div className="absolute right-3 top-3">
          {showQr ? (
            <div className="rounded-xl bg-white p-1 shadow-sm">
              <CardQr value={qrValue} form={form} colors={colors} size={52} />
            </div>
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-black/45 text-white backdrop-blur-sm">
              <ExternalLink className="h-4 w-4" />
            </span>
          )}
        </div>
      </div>

      <section className="relative z-10 -mt-8 mx-3 rounded-2xl bg-white px-4 pb-4 pt-4 shadow-[0_8px_24px_rgba(0,0,0,0.18)]">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[28px] font-bold leading-[1.05] tracking-[-0.03em] text-black">
              {name}
            </h2>
            {title ? (
              <p className="mt-2 text-[13px] leading-snug text-gray-500">
                {title}
              </p>
            ) : null}
            <div className="mt-3">
              {logo ? (
                <img
                  src={logo}
                  alt=""
                  className="h-6 max-w-[160px] object-contain object-left"
                />
              ) : company ? (
                <p className="text-[16px] font-extrabold tracking-[-0.03em] text-black">
                  {company}
                </p>
              ) : null}
            </div>
          </div>
          <div className="h-[132px] w-[108px] shrink-0 overflow-hidden rounded-xl bg-gray-100">
            <CardTemplateAvatar
              avatarUrl={form.avatar_url}
              displayName={name}
              sizePx={132}
              className="!h-[132px] !w-[132px] !max-w-none rounded-none"
            />
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => onLeadCapture?.()}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold text-black"
            style={{ background: accent }}
          >
            <ExternalLink className="h-4 w-4" />
            Exchange contact
          </button>
          <button
            type="button"
            onClick={() => onSaveContact?.()}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white text-[14px] font-semibold text-black"
          >
            <Download className="h-4 w-4" />
            Save contact
          </button>
        </div>
      </section>

      {bio ? (
        <section className="mx-3 mt-3 rounded-2xl bg-white px-4 py-4">
          <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-black">
            Bio
          </h3>
          <p className="mt-2 whitespace-pre-wrap text-[14px] leading-[1.55] text-gray-800">
            {bio}
          </p>
        </section>
      ) : null}

      {icons.length ? (
        <section className="mx-3 mt-3 rounded-2xl bg-white px-4 py-4">
          <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-black">
            Social
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {icons.map((row) => {
              const type = String(row.type || "link").toLowerCase();
              return (
                <span
                  key={`${type}-${row.url}`}
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#f3f4f6]"
                  style={{ color: SOCIAL_COLOR[type] || "#111111" }}
                >
                  <SocialLinkIcon type={type} className="h-5 w-5" />
                </span>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function Template25(props: TemplateProps) {
  return <ProfileCoverCard {...props} />;
}

export default Template25;
