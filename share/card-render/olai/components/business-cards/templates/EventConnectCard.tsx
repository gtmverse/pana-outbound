// Vendored from olai-frontend/components/business-cards/templates/EventConnectCard.tsx by scripts/sync-card-render.sh — do not edit here.
import { useId } from "react";
import { Calendar, Globe, Mail, MapPin, Phone } from "lucide-react";
import { Poppins } from "next/font/google";
import type { BusinessCard, TemplateProps } from "../types";
import { DEFAULT_COLORS } from "../color-palettes";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { SocialLinkIcon } from "../SocialLinkIcon";
import CardQr from "./CardQr";
import { CompanyLogoMark } from "./CompanyLogoMark";
import { connectButtonLabel, saveContactLabel, showConnectAction } from "../individualCardActions";
import { linkText } from "../linkDisplay";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const SKIP_ICON_TYPES = new Set([
  "department",
  "accreditations",
  "event",
  "event_date",
  "phone",
  "address",
  "location",
  "email",
  "caption",
]);

const DEFAULT_FOOTER =
  "Great Conversations lead to greater opportunities";

export const EVENT_CONNECT_PREVIEW: Partial<BusinessCard> = {
  full_name: "Divya Thara",
  designation: "Marketing Leader",
  company_name: "Saas Enthusiast",
  card_title: "Saastr 2026",
  location: "San Francisco, CA",
  bio: DEFAULT_FOOTER,
  social_links: [
    { type: "event_date", url: "Sep 29 - 30, 2026" },
    { type: "department", url: "Event Marketing, AI in Saas, Partnership" },
    { type: "accreditations", url: "Founders, CMOs, Event Leaders" },
    { type: "instagram", url: "https://instagram.com" },
    { type: "linkedin", url: "https://linkedin.com" },
    { type: "whatsapp", url: "https://wa.me/1" },
    { type: "twitter", url: "https://x.com" },
  ],
};

function splitTags(value?: string | null) {
  return String(value || "")
    .split(/[,·|/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 6);
}

function socialValue(form: BusinessCard, type: string) {
  return (
    form.social_links?.find(
      (row) => String(row.type || "").toLowerCase() === type,
    )?.url || ""
  ).trim();
}

function roleTitles(form: BusinessCard) {
  const designation = (form.designation || "").trim();
  const parts = designation
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  const company = (form.company_name || "").trim();
  if (parts.length >= 2) return parts.slice(0, 2);
  if (parts[0] && company && company.toLowerCase() !== parts[0].toLowerCase()) {
    return [parts[0], company];
  }
  if (parts[0]) return [parts[0]];
  if (company) return [company];
  return [];
}

function eventTitle(form: BusinessCard) {
  const raw = (form.card_title || socialValue(form, "event")).trim();
  if (!raw) return "";
  if (/^attending\b/i.test(raw)) return raw;
  return `Attending ${raw}`;
}

/** Email, phone and website rows; the card has no other place for them. */
function contactDetails(form: BusinessCard) {
  const email = (form.work_email || "").trim();
  const number = (form.phone_number || "").trim();
  const code = (form.phone_country_code || "").trim();
  const phone = number && code && !number.startsWith("+") && !number.startsWith(code) ? `${code} ${number}` : number;
  const site = (form.website || "").trim();
  return [
    email ? { key: "email", Icon: Mail, text: linkText(form, email), href: `mailto:${email}` } : null,
    phone ? { key: "phone", Icon: Phone, text: linkText(form, phone), href: `tel:${phone.replace(/\s+/g, "")}` } : null,
    site ? { key: "website", Icon: Globe, text: linkText(form, site, (url) => url.replace(/^https?:\/\//i, "").replace(/\/$/, "")), href: linkHref(site) } : null,
  ].filter((row): row is NonNullable<typeof row> => Boolean(row));
}

function eventDate(form: BusinessCard) {
  return socialValue(form, "event_date");
}

function socialRows(form: BusinessCard) {
  return (form.social_links || [])
    .filter((row) => {
      const type = String(row.type || "").toLowerCase();
      return Boolean(row.url?.trim()) && !SKIP_ICON_TYPES.has(type);
    });
}

const SOCIAL_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  twitter: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  github: "GitHub",
  website: "Website",
  link: "Link",
  threads: "Threads",
  youtube: "YouTube",
  snapchat: "Snapchat",
  tiktok: "TikTok",
  twitch: "Twitch",
  yelp: "Yelp",
  whatsapp: "WhatsApp",
  signal: "Signal",
  discord: "Discord",
  skype: "Skype",
  telegram: "Telegram",
  cashapp: "Cash App",
  calendly: "Calendly",
  notion: "Notion",
  paypal: "PayPal",
  venmo: "Venmo",
};

function socialLabel(row: { type?: string; label?: string }) {
  const custom = (row.label || "").trim();
  if (custom) return custom;
  const type = (row.type || "link").toLowerCase();
  return SOCIAL_LABELS[type] || type.charAt(0).toUpperCase() + type.slice(1);
}

function linkHref(url: string) {
  const raw = url.trim();
  if (/^https?:\/\//i.test(raw) || /^(mailto|tel):/i.test(raw)) return raw;
  return `https://${raw}`;
}

const WAVE_START = "#B5A8FE";
const WAVE_END = "#FFBEE7";

function mixWithWhite(hex: string, amount: number) {
  const raw = hex.replace("#", "");
  if (raw.length !== 6) return "#F8D3FF";
  const channel = (index: number) => {
    const value = parseInt(raw.slice(index, index + 2), 16);
    return Math.round(value + (255 - value) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

function WaveHeader({
  id,
  start,
  end,
}: {
  id: string;
  start: string;
  end: string;
}) {
  return (
    <svg
      width="430"
      height="222"
      viewBox="0 0 430 222"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path
        d="M166.776 138.843C166.776 138.843 34.6612 154.682 0 126.963V0H430V222C430 222 239.447 194.281 166.776 138.843Z"
        fill={`url(#${id})`}
      />
      <defs>
        <linearGradient
          id={id}
          x1="215"
          y1="0"
          x2="215"
          y2="222"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor={start} />
          <stop offset="1" stopColor={end} />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function EventConnectCard({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  requireCardActions = false,
  hideQr = false,
  suppressCardQr = false,
}: TemplateProps) {
  const waveId = useId().replace(/:/g, "");
  const waveStart = colors.waveStart || WAVE_START;
  const waveEnd = colors.waveEnd || WAVE_END;
  const ring =
    waveStart.toLowerCase() === WAVE_START.toLowerCase() &&
    waveEnd.toLowerCase() === WAVE_END.toLowerCase()
      ? "#F8D3FF"
      : mixWithWhite(waveEnd, 0.45);
  const accent = colors.primary || "#750cff";
  const lilac = colors.tertiary || "#eddfff";
  const name = form.full_name || "Your Name";
  const titles = roleTitles(form);
  const attending = eventTitle(form);
  const location = (form.location || "").trim();
  const date = eventDate(form);
  const showEvent = Boolean(attending || location || date);
  const interests = splitTags(socialValue(form, "department"));
  const meeting = splitTags(socialValue(form, "accreditations"));
  const icons = socialRows(form);
  const primaryIcons = icons.slice(0, 4);
  const extraIcons = icons.slice(4);
  const footer = (form.bio || "").trim() || DEFAULT_FOOTER;
  const details = contactDetails(form);
  const showQr = !hideQr && !suppressCardQr && Boolean((qrValue || "").trim());
  const showLead = showConnectAction(form, requireCardActions);
  const ctaLabel = connectButtonLabel(form, "Let's Connect");

  return (
    <div
      className={`${poppins.className} relative flex w-[380px] flex-col overflow-hidden bg-white text-black`}
      style={{ minHeight: 760 }}
    >
      <div className="relative h-[196px] shrink-0 overflow-hidden">
        <div
          className="origin-top-left"
          style={{ transform: "scale(0.88372)" }}
        >
          <WaveHeader id={waveId} start={waveStart} end={waveEnd} />
        </div>
        <CompanyLogoMark logo={form.company_logo} website={form.website} className="absolute right-5 top-3 z-10" />
        <div
          className="absolute flex items-center justify-center rounded-full"
          style={{
            left: 31,
            top: 43,
            width: 136,
            height: 136,
            background: ring,
          }}
        >
          <CardTemplateAvatar
            avatarUrl={form.avatar_url}
            displayName={name}
            sizePx={104}
            className="overflow-hidden rounded-full"
          />
        </div>
      </div>
      {showQr ? (
        <div
          className="absolute z-10 overflow-hidden bg-white"
          style={{ right: 20, top: 102, width: 120, height: 120, borderRadius: 16 }}
        >
          <CardQr
            value={qrValue}
            form={form}
            colors={colors}
            size={120}
            transparent
          />
        </div>
      ) : null}

      <div className="px-[31px] pt-1">
        <h2 className="text-[24px] font-semibold leading-normal text-black">
          {name}
        </h2>
        {titles.length ? (
          <div className="mt-3 flex items-center gap-2.5 whitespace-nowrap">
            <p className="text-[16px] font-medium leading-normal text-black/60">
              {titles[0]}
            </p>
            {titles[1] ? (
              <>
                <span
                  className="h-[21px] w-[3px] shrink-0 rounded-[1px] bg-[#e3e3e3]"
                  aria-hidden
                />
                <p className="text-[16px] font-medium leading-normal text-black/60">
                  {titles[1]}
                </p>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {showEvent ? (
        <div
          className="mx-[18px] mt-4 rounded-[5px] px-[15px] py-2.5"
          style={{ background: lilac }}
        >
          {attending ? (
            <p
              className="text-[16px] font-semibold leading-normal"
              style={{ color: accent }}
            >
              {attending}
            </p>
          ) : null}
          {location || date ? (
            <div
              className={`flex items-center gap-4 text-[12px] font-normal text-black/60 ${attending ? "mt-2" : ""}`}
            >
              {location ? (
                <span className="flex min-w-0 items-center gap-1.5">
                  <MapPin className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{location}</span>
                </span>
              ) : null}
              {date ? (
                <span className="flex min-w-0 items-center gap-1.5">
                  <Calendar className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{date}</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {interests.length ? (
        <div className="mx-[18px] mt-4">
          <p className="text-[16px] font-semibold leading-normal">
            I&apos;m interested in
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {interests.map((tag) => (
              <span
                key={tag}
                className="inline-flex h-[34px] items-center rounded-full px-3 text-[13px] font-normal text-black/60"
                style={{ background: lilac }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {meeting.length ? (
        <div className="mx-[18px] mt-4">
          <p className="text-[16px] font-semibold leading-normal">
            Looking to meet
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {meeting.map((tag) => (
              <span
                key={tag}
                className="inline-flex h-[34px] items-center rounded-full bg-[#eaf4fd] px-3 text-[13px] font-normal text-black/60"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {primaryIcons.length ? (
        <div className="mt-5 flex items-center justify-center gap-10">
          {primaryIcons.map((row, index) => {
            const href = linkHref(row.url);
            return (
              <a
                key={`${row.type}-${row.url}-${index}`}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="flex h-10 w-10 items-center justify-center rounded-[6px]"
                style={{ background: lilac, color: accent }}
                aria-label={row.type || "link"}
              >
                <SocialLinkIcon
                  type={row.type || "link"}
                  className="h-[22px] w-[22px]"
                />
              </a>
            );
          })}
        </div>
      ) : null}

      {details.length ? (
        <div className="mx-[18px] mt-5 flex flex-col gap-2">
          {details.map(({ key, Icon, text, href }) => (
            <a
              key={key}
              href={href}
              target={key === "website" ? "_blank" : undefined}
              rel={key === "website" ? "noreferrer" : undefined}
              className="flex items-center gap-3 rounded-[6px] px-3 py-2"
              style={{ background: lilac }}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" style={{ color: accent }} strokeWidth={1.75} />
              <span className="truncate text-[14px] font-normal text-black/70">{text}</span>
            </a>
          ))}
        </div>
      ) : null}

      <div className="mx-[18px] mt-5 flex flex-col gap-2">
        {showLead ? (
          <button
            type="button"
            onClick={() => onLeadCapture?.()}
            className="flex h-10 w-full items-center justify-center rounded-full text-[14px] font-normal text-white transition-opacity hover:opacity-95"
            style={{ background: accent }}
          >
            {ctaLabel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onSaveContact?.()}
          className="flex h-10 w-full items-center justify-center rounded-full text-[14px] font-normal transition-opacity hover:opacity-95"
          style={
            showLead
              ? { background: "#fff", color: accent, border: `1px solid ${accent}` }
              : { background: accent, color: "#fff" }
          }
        >
          {saveContactLabel(form, "Save Contact")}
        </button>
      </div>

      <p
        className={`mx-auto mt-4 max-w-[260px] text-center text-[16px] font-medium leading-normal text-black/60 ${extraIcons.length ? "" : "pb-6"}`}
      >
        {footer}
      </p>

      {extraIcons.length ? (
        <div className="mx-[18px] mt-4 flex flex-col items-start gap-3 pb-6">
          {extraIcons.map((row, index) => {
            const href = linkHref(row.url);
            const label = socialLabel(row);
            return (
              <a
                key={`extra-${row.type}-${row.url}-${index}`}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3"
              >
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px]"
                  style={{ background: lilac, color: accent }}
                >
                  <SocialLinkIcon
                    type={row.type || "link"}
                    className="h-[22px] w-[22px]"
                  />
                </span>
                <span className="text-[14px] font-normal leading-normal text-black/60">
                  {label}
                </span>
              </a>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function Template26(props: TemplateProps) {
  return <EventConnectCard {...props} />;
}

export default Template26;
