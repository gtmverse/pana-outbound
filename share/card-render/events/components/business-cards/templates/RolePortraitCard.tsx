// Vendored from frontend/components/business-cards/templates/RolePortraitCard.tsx by scripts/sync-card-render.sh — do not edit here.
import type { BusinessCard, CardColors, TemplateProps } from "../types";
import { DEFAULT_COLORS, fieldCaption, hasCustomShell, inkOn, shellBackground } from "../color-palettes";
import { connectButtonLabel, leadFormEnabled, saveContactLabel } from "../individualCardActions";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { SocialLinkIcon } from "../SocialLinkIcon";
import { WavePattern } from "../patterns";
import CardQr from "./CardQr";

export type RolePortraitVariant =
  | "professional"
  | "executive"
  | "consultant"
  | "investor";

const SKIP_ICON_TYPES = new Set([
  "department",
  "accreditations",
  "phone",
  "address",
  "location",
  "caption",
]);

function socialRows(form: BusinessCard) {
  return (form.social_links || [])
    .filter((row) => {
      const type = String(row.type || "").toLowerCase();
      return Boolean(row.url?.trim()) && !SKIP_ICON_TYPES.has(type);
    })
    .slice(0, 4);
}

function splitTags(value?: string | null) {
  return String(value || "")
    .split(/[,·|/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 4);
}

function cardTags(form: BusinessCard, prefer: "department" | "accreditations") {
  const department = form.social_links?.find(
    (row) => String(row.type || "").toLowerCase() === "department",
  )?.url;
  const accreditations = form.social_links?.find(
    (row) => String(row.type || "").toLowerCase() === "accreditations",
  )?.url;
  const primary = prefer === "department" ? department : accreditations;
  const secondary = prefer === "department" ? accreditations : department;
  const tags = splitTags(primary);
  if (tags.length) return tags;
  return splitTags(secondary);
}

function meetingUrl(form: BusinessCard) {
  const calendly = form.social_links?.find(
    (row) => String(row.type || "").toLowerCase() === "calendly",
  )?.url;
  const raw = (calendly || form.website || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

function themeFor(variant: RolePortraitVariant, colors: CardColors) {
  if (variant === "executive") {
    const bg = colors.secondary || "#0f172a";
    return {
      cardBg: bg,
      text: "#f8fafc",
      muted: "rgba(248,250,252,0.68)",
      name: "#ffffff",
      iconBg: "rgba(255,255,255,0.1)",
      iconColor: "#ffffff",
      ctaBg: "#ffffff",
      ctaColor: bg,
      secondaryCtaBorder: "rgba(255,255,255,0.28)",
      tagBg: "rgba(255,255,255,0.1)",
      tagColor: "#e2e8f0",
      ring: "rgba(255,255,255,0.92)",
      qrWrap: "#ffffff",
      wave: "rgba(255,255,255,0.08)",
      footer: "Great conversations create opportunities.",
      primaryLabel: "Save Contact",
      secondaryLabel: "Book a Meeting",
      tagsLabel: "",
      preferTags: "department" as const,
      showTags: false,
      showWave: true,
    };
  }
  if (variant === "consultant") {
    const cta = colors.primary || "#8b5e3c";
    return {
      cardBg: colors.background || "#f4eee6",
      text: "#3f2f23",
      muted: "#7a6758",
      name: colors.secondary || "#2c2118",
      iconBg: "rgba(255,255,255,0.78)",
      iconColor: "#3f2f23",
      ctaBg: cta,
      ctaColor: "#ffffff",
      secondaryCtaBorder: "transparent",
      tagBg: "rgba(255,255,255,0.78)",
      tagColor: "#5c4a3c",
      ring: "#ffffff",
      qrWrap: "#ffffff",
      wave: "rgba(255,255,255,0.52)",
      footer: "Let's build what's next.",
      primaryLabel: "Book a Consultation",
      secondaryLabel: "",
      tagsLabel: "",
      preferTags: "department" as const,
      showTags: true,
      showWave: true,
    };
  }
  if (variant === "investor") {
    const bg = colors.secondary || "#12261d";
    const cta = colors.tertiary || "#d7f5e3";
    return {
      cardBg: bg,
      text: "#ecfdf3",
      muted: "rgba(236,253,243,0.7)",
      name: "#ffffff",
      iconBg: "rgba(255,255,255,0.08)",
      iconColor: "#ecfdf3",
      ctaBg: cta,
      ctaColor: bg,
      secondaryCtaBorder: "transparent",
      tagBg: "rgba(215,245,227,0.12)",
      tagColor: "#d7f5e3",
      ring: "rgba(255,255,255,0.92)",
      qrWrap: "#ffffff",
      wave: "",
      footer: "",
      primaryLabel: "Save Contact",
      secondaryLabel: "",
      tagsLabel: "Investment interests",
      preferTags: "accreditations" as const,
      showTags: true,
      showWave: false,
    };
  }
  const ink = colors.secondary || "#111827";
  const cta = colors.primary || "#111827";
  return {
    cardBg: colors.background || "#ffffff",
    text: ink,
    muted: "#6b7280",
    name: ink,
    iconBg: "#f3f4f6",
    iconColor: ink,
    ctaBg: cta,
    ctaColor: "#ffffff",
    secondaryCtaBorder: "transparent",
    tagBg: "#f3f4f6",
    tagColor: "#374151",
    ring: "#ffffff",
    qrWrap: "#ffffff",
    wave: "",
    footer: "Let's connect and make every event count.",
    primaryLabel: "Save Contact",
    secondaryLabel: "",
    tagsLabel: "",
    preferTags: "department" as const,
    showTags: false,
    showWave: false,
  };
}

export function RolePortraitCard({
  variant,
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr = false,
  suppressCardQr = false,
}: TemplateProps & { variant: RolePortraitVariant }) {
  const theme = themeFor(variant, colors);
  const name = form.full_name || "Your Name";
  const title = form.designation || "";
  const company = form.company_name || "";
  const bio = (form.bio || "").trim();
  const logo = (form.company_logo || "").trim();
  const icons = socialRows(form);
  const tags = theme.showTags ? cardTags(form, theme.preferTags) : [];
  const bookUrl = meetingUrl(form);
  const showQr = !hideQr && !suppressCardQr && Boolean((qrValue || "").trim());
  const wordmark = (company || "Card").split(/\s+/)[0];

  return (
    <div
      className="relative flex h-full min-h-[720px] w-[380px] flex-col overflow-hidden rounded-[28px] text-center"
      style={{
        background: hasCustomShell(colors, theme.cardBg)
          ? shellBackground(colors, theme.cardBg)
          : theme.cardBg,
        color: hasCustomShell(colors, theme.cardBg)
          ? inkOn(colors.background || colors.waveStart || theme.cardBg)
          : theme.text,
        fontFamily: "'General Sans', system-ui, sans-serif",
        boxShadow: "0 18px 48px rgba(15,23,42,0.14)",
      }}
    >
      {theme.showWave ? (
        <WavePattern id={`wave-${variant}`} fill={theme.wave} />
      ) : null}

      <div className="relative z-10 flex items-center justify-between px-6 pt-6">
        {logo ? (
          <img
            src={logo}
            alt=""
            className="h-7 max-w-[128px] object-contain object-left"
          />
        ) : (
          <p
            className="text-[16px] font-semibold tracking-tight"
            style={{ color: theme.name }}
          >
            {wordmark}
            <span className="align-super text-[10px] font-medium opacity-60">
              +
            </span>
          </p>
        )}
        {showQr ? (
          <div
            className="shrink-0 rounded-[12px] p-[5px]"
            style={{ background: theme.qrWrap }}
          >
            <CardQr value={qrValue} form={form} colors={colors} size={56} />
          </div>
        ) : (
          <span className="h-7 w-7" />
        )}
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center px-8 pb-8 pt-6">
        <div
          className="rounded-full p-[3px]"
          style={{
            background: theme.ring,
            boxShadow: "0 10px 28px rgba(0,0,0,0.12)",
          }}
        >
          <CardTemplateAvatar
            avatarUrl={form.avatar_url}
            displayName={name}
            sizePx={124}
            className="overflow-hidden rounded-full"
          />
        </div>

        <h2
          className="mt-5 text-[26px] font-semibold leading-[1.15] tracking-[-0.03em]"
          style={{ color: theme.name }}
        >
          {name}
        </h2>
        {title ? (
          <p
            className="mt-1.5 text-[15px] font-medium leading-snug"
            style={{ color: theme.muted }}
          >
            {title}
          </p>
        ) : null}
        {company ? (
          <p
            className="mt-0.5 text-[14px] font-medium leading-snug"
            style={{ color: theme.text }}
          >
            {company}
          </p>
        ) : null}
        {bio ? (
          <p
            className="mt-3 max-w-[276px] text-[13px] leading-[1.55]"
            style={{ color: theme.muted }}
          >
            {bio}
          </p>
        ) : null}

        {tags.length ? (
          <div className="mt-4 w-full">
            {theme.tagsLabel ? (
              <p
                className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em]"
                style={{ color: theme.muted }}
              >
                {(form.social_links || []).find((row) => String(row.type || "").toLowerCase() === "accreditations")?.label || theme.tagsLabel}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-center gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full px-2.5 py-[5px] text-[11px] font-medium"
                  style={{ background: theme.tagBg, color: theme.tagColor }}
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {icons.length ? (
          <div className="mt-5 flex items-center justify-center gap-2.5">
            {icons.map((row) => (
              <span
                key={`${row.type}-${row.url}`}
                className="flex h-10 w-10 items-center justify-center rounded-[14px]"
                style={{ background: theme.iconBg, color: theme.iconColor }}
              >
                <SocialLinkIcon
                  type={row.type || "link"}
                  className="h-[18px] w-[18px]"
                />
              </span>
            ))}
          </div>
        ) : null}

        <div className="mt-auto w-full max-w-[276px] pt-7">
          <button
            type="button"
            onClick={() => onSaveContact?.()}
            className="w-full rounded-full px-5 py-[13px] text-[15px] font-semibold tracking-[-0.01em] transition-opacity hover:opacity-95"
            style={{ background: theme.ctaBg, color: theme.ctaColor }}
          >
            {saveContactLabel(form, theme.primaryLabel)}
          </button>
          {leadFormEnabled(form) ? (
            <button
              type="button"
              onClick={() => onLeadCapture?.()}
              className="mt-2.5 w-full rounded-full border-[1.5px] px-5 py-[11.5px] text-[15px] font-semibold tracking-[-0.01em] transition-opacity hover:opacity-95"
              style={{ borderColor: theme.ctaBg, color: theme.ctaBg }}
            >
              {connectButtonLabel(form)}
            </button>
          ) : null}
          {theme.secondaryLabel && bookUrl ? (
            <a
              href={bookUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2.5 flex w-full items-center justify-center rounded-full border px-5 py-[11px] text-[15px] font-semibold tracking-[-0.01em]"
              style={{
                borderColor: theme.secondaryCtaBorder,
                color: theme.text,
              }}
            >
              {(form.social_links || []).find((row) => String(row.type || "").toLowerCase() === "calendly")?.label || theme.secondaryLabel}
            </a>
          ) : null}
          {fieldCaption(form, "headline", theme.footer) ? (
            <p
              className="mt-5 text-[13px] italic leading-snug"
              style={{
                color: theme.muted,
                fontFamily: "Georgia, 'Times New Roman', serif",
              }}
            >
              {fieldCaption(form, "headline", theme.footer)}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function Template21(props: TemplateProps) {
  return <RolePortraitCard variant="professional" {...props} />;
}

export function Template22(props: TemplateProps) {
  return <RolePortraitCard variant="executive" {...props} />;
}

export function Template23(props: TemplateProps) {
  return <RolePortraitCard variant="consultant" {...props} />;
}

export function Template24(props: TemplateProps) {
  return <RolePortraitCard variant="investor" {...props} />;
}

export default Template21;
