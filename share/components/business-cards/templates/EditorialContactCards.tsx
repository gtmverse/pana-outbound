import {
  ArrowUpRight,
  Check,
  Download,
  Globe,
  Mail,
  MapPin,
  Phone,
  Share2,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import { cn } from "@/lib/utils";
import { IndividualConnect, useIndividualCard } from "../cardActionMode";
import { connectButtonLabel, leadFormEnabled, saveContactLabel } from "../individualCardActions";
import {
  buttonLabel,
  fieldCaption,
  inkOn,
  mixHex,
  shellBackground,
  shellFlat,
} from "../color-palettes";
import CardQr from "./CardQr";
import type { BusinessCard, CardColors, TemplateProps } from "../types";

const ALDER_BG = "#101112";
const ALDER_ACCENT = "#E9E7E1";
const BLUE_BG = "#ffffff";
const BLUE_ACCENT = "#1643B8";
const CAMPUS_BG = "#FFFDF5";
const CAMPUS_ACCENT = "#EE694B";
const CAMPUS_STICKER = "#F5D859";
const DAYMARK_BG = "#F7F4EB";
const DAYMARK_ACCENT = "#F4C454";
const DAYMARK_PETROL = "#163F49";
const FORMA_BG = "#F3EFF5";
const FORMA_ACCENT = "#30213F";
const FORMA_LIME = "#D5ED91";

const STRUCTURAL_LINKS = new Set([
  "email",
  "phone",
  "website",
  "address",
  "location",
  "caption",
  "department",
  "accreditations",
  "hours",
  "event",
  "event_date",
]);

export const EDITORIAL_CARD_PREVIEWS: Record<string, Partial<BusinessCard>> = {
  "template-46": {
    full_name: "James Bennett",
    designation: "Founder & Creative Director",
    company_name: "Alder & Co.",
    card_title: "Alder & Co. / Independent studio",
    location: "Portland, Oregon",
    work_email: "james@alderstudio.example",
    phone_country_code: "+1",
    phone_number: "(503) 555-0168",
    website: "alderstudio.example",
    avatar_url: "/card-art/james-gold.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-47": {
    full_name: "Evelyn Chen",
    designation: "Founder & Brand Strategist",
    company_name: "Bluepoint Studio",
    card_title: "Founders Summit 2026",
    bio: "Booth B-24",
    location: "Seattle, Washington",
    work_email: "evelyn@bluepoint.example",
    phone_country_code: "+1",
    phone_number: "(206) 555-0124",
    website: "bluepoint.example",
    avatar_url: "/card-art/anika-founder.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-48": {
    full_name: "Noah Williams",
    designation: "Computer Science Undergraduate",
    company_name: "Northbridge University",
    card_title: "Student",
    bio: "My next chapter.\nOpen to software internships.",
    location: "Class of 2027",
    work_email: "noah@student.example",
    phone_country_code: "+44",
    phone_number: "7700 900142",
    website: "noahwilliams.example",
    avatar_url: "/card-art/jhon-portrait.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "github", label: "GitHub", url: "https://github.com/your-profile" },
    ],
  },
  "template-49": {
    full_name: "Elena Rossi",
    designation: "Solo Founder",
    company_name: "Daymark",
    card_title: "For independent builders",
    bio: "Big ideas.\nClear next steps.\nYour ideas, projects, and priorities. One calm place to move them forward.",
    location: "Milan, Italy",
    work_email: "elena@daymark.example",
    phone_country_code: "+39",
    phone_number: "02 0000 0168",
    website: "daymark.example",
    avatar_url: "/card-art/olivia-rose.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "twitter", label: "Twitter/X", url: "https://x.com/your-profile" },
    ],
  },
  "template-50": {
    full_name: "Rachel Adams",
    designation: "Founder & Creative Director",
    company_name: "Forma Studio",
    bio: "Brand strategy & design",
    location: "San Francisco, CA",
    work_email: "rachel@formastudio.example",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "formastudio.example",
    avatar_url: "/card-art/chloe-forma.jpg",
    banner_image_url: "/card-art/sophia-banner.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
};

function palette(colors: CardColors | undefined, designedBg: string, designedAccent: string) {
  const flat = shellFlat(colors, designedBg);
  const ink = inkOn(flat);
  const accent = (colors?.primary || "").trim() || designedAccent;
  return {
    background: shellBackground(colors, designedBg),
    flat,
    ink,
    muted: mixHex(ink, flat, 0.48),
    line: mixHex(ink, flat, 0.84),
    row: mixHex(ink, flat, 0.94),
    accent,
    onAccent: inkOn(accent),
  };
}

function socialRows(form: BusinessCard) {
  return (form.social_links || []).filter((row) => {
    const type = String(row.type || "link").toLowerCase();
    if (STRUCTURAL_LINKS.has(type)) return false;
    return Boolean((row.url || "").trim() || (row.label || "").trim());
  });
}

function linkLabel(type: string, label?: string) {
  const custom = (label || "").trim();
  if (custom) return custom;
  const known: Record<string, string> = {
    linkedin: "LinkedIn",
    instagram: "Instagram",
    behance: "Behance",
    twitter: "X",
    x: "X",
    facebook: "Facebook",
    youtube: "YouTube",
    tiktok: "TikTok",
    github: "GitHub",
    whatsapp: "WhatsApp",
    calendly: "Calendly",
  };
  return known[type] || type.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function hrefFor(url: string) {
  const value = url.trim();
  if (!value) return "";
  if (/^(https?:|mailto:|tel:|sms:)/i.test(value)) return value;
  return `https://${value}`;
}

function prettyUrl(url: string) {
  return url.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

function phoneText(form: BusinessCard) {
  const number = (form.phone_number || "").trim();
  if (!number) return "";
  const code = (form.phone_country_code || "").trim();
  if (!code || number.startsWith(code)) return number;
  return `${code} ${number}`;
}

function phoneHref(form: BusinessCard) {
  const raw = `${form.phone_country_code || ""}${form.phone_number || ""}`;
  const digits = raw.replace(/[^\d+]/g, "");
  return digits ? `tel:${digits}` : "";
}

function initials(name: string) {
  const letters = name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return letters || "?";
}

function Portrait({
  form,
  className,
  ink,
  style,
  imageClassName,
}: {
  form: BusinessCard;
  className?: string;
  ink: string;
  style?: CSSProperties;
  imageClassName?: string;
}) {
  const name = form.full_name?.trim() || "Contact";
  const src = avatarPhotoSrcForDisplay(form.avatar_url || form.card_avatar_url || "");
  return (
    <div className={cn("overflow-hidden bg-black/10", className)} style={style}>
      {src ? (
        <img src={src} alt="" className={cn("h-full w-full object-cover", imageClassName)} />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center text-2xl font-medium"
          style={{ color: ink }}
        >
          {initials(name)}
        </div>
      )}
    </div>
  );
}

async function shareCard(url: string, title: string) {
  if (typeof navigator === "undefined" || !url) return;
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return;
    } catch {
      return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    /* clipboard can be blocked in a preview frame */
  }
}

function BrandMark({ logo, accent, children }: { logo?: string; accent: string; children: ReactNode }) {
  const src = avatarPhotoSrcForDisplay(logo || "");
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className="h-7 w-auto max-w-[160px] object-contain object-left"
      />
    );
  }
  return (
    <span className="flex h-6 w-6 items-center justify-center" style={{ color: accent }}>
      {children}
    </span>
  );
}

function ContactRow({
  href,
  icon,
  label,
  ink,
  muted,
  line,
}: {
  href?: string;
  icon: ReactNode;
  label: string;
  ink: string;
  muted: string;
  line: string;
}) {
  const content = (
    <>
      <span className="flex h-4 w-4 shrink-0 items-center justify-center" style={{ color: muted }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: muted }} />
    </>
  );
  if (!href) {
    return (
      <div
        className="flex cursor-default select-text items-center gap-3 border-b py-3 text-[13px]"
        style={{ color: ink, borderColor: line }}
      >
        {content}
      </div>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-3 border-b py-3 text-[13px] no-underline"
      style={{ color: ink, borderColor: line }}
    >
      {content}
    </a>
  );
}

function SaveButton({
  form,
  fallback,
  accent,
  onAccent,
  onClick,
  onConnect,
}: {
  form: BusinessCard;
  fallback: string;
  accent: string;
  onAccent: string;
  onClick?: () => void;
  onConnect?: () => void;
}) {
  const individual = useIndividualCard();
  const label = individual ? saveContactLabel(form, fallback) : buttonLabel(form, fallback);
  const showConnect = individual && leadFormEnabled(form);
  if (showConnect) {
    return (
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 flex-1 items-center justify-between rounded-full py-2 pl-5 pr-2 text-sm font-medium"
          style={{ backgroundColor: accent, color: onAccent }}
        >
          <span className="truncate">{label}</span>
          <Download className="h-4 w-4 shrink-0" />
        </button>
        <button
          type="button"
          onClick={onConnect}
          className="flex min-w-0 flex-1 items-center justify-center rounded-full px-3 py-2 text-sm font-medium"
          style={{ backgroundColor: onAccent, color: accent }}
        >
          <span className="truncate">{connectButtonLabel(form)}</span>
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-4 flex w-full items-center justify-between rounded-full py-2 pl-5 pr-2 text-sm font-medium"
      style={{ backgroundColor: accent, color: onAccent }}
    >
      <span className="truncate">{label}</span>
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
        style={{ backgroundColor: onAccent, color: accent }}
      >
        <Download className="h-4 w-4" />
      </span>
    </button>
  );
}

function QrBlock({
  qrValue,
  form,
  colors,
  caption,
  muted,
}: {
  qrValue: string;
  form: BusinessCard;
  colors?: CardColors;
  caption: string;
  muted: string;
}) {
  return (
    <figure className="m-0 flex shrink-0 flex-col items-center gap-1.5">
      <div className="overflow-hidden rounded-xl bg-white p-1.5">
        <CardQr
          value={qrValue}
          form={form}
          colors={
            colors || {
              background: "#ffffff",
              primary: "#111111",
              secondary: "#666666",
              tertiary: "#ffffff",
            }
          }
          size={84}
        />
      </div>
      <figcaption
        className="text-[9px] font-medium uppercase tracking-[0.14em]"
        style={{ color: muted }}
      >
        {caption}
      </figcaption>
    </figure>
  );
}

export function Template46({
  form,
  qrValue,
  colors,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
}: TemplateProps) {
  const tone = palette(colors, ALDER_BG, ALDER_ACCENT);
  const name = form.full_name?.trim() || "Your name";
  const [first, ...rest] = name.split(/\s+/);
  const last = rest.join(" ");
  const company = form.company_name?.trim() || "";
  const eyebrow = form.card_title?.trim() || company;
  const role = form.designation?.trim() || "";
  const location = form.location?.trim() || "";
  const bio = form.bio?.trim() || "";
  const email = form.work_email?.trim() || "";
  const phone = phoneText(form);
  const site = form.website?.trim() || "";
  const address = form.address?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const links = socialRows(form);
  const department = (form.social_links || []).find(
    (row) => String(row.type || "").toLowerCase() === "department" && (row.url || "").trim(),
  );

  return (
    <article
      className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4"
      style={{ background: tone.background, color: tone.ink }}
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <BrandMark logo={form.company_logo} accent={tone.accent}>
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
              <path
                d="M16 27V8M16 19C5 19 4 10 5 5c9 0 12 6 11 14Zm0-4c0-8 6-12 12-11 0 7-4 12-12 11Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </BrandMark>
          {form.company_logo ? null : (
            <p className="truncate text-sm tracking-tight">{company}</p>
          )}
        </div>
        {qrValue ? (
          <button
            type="button"
            aria-label="Share contact"
            className="flex h-8 w-8 items-center justify-center rounded-full"
            style={{ color: tone.muted }}
            onClick={() => shareCard(qrValue, name)}
          >
            <Share2 className="h-4 w-4" />
          </button>
        ) : null}
      </header>

      <Portrait
        form={form}
        ink={tone.ink}
        className="mx-auto mt-4 h-40 w-40 rounded-full"
      />

      <section className={cn("mt-5 flex items-start gap-4", showQr ? "justify-between" : "")}>
        <div className="min-w-0 flex-1">
          {eyebrow ? (
            <p
              className="text-[10px] font-medium uppercase tracking-[0.16em]"
              style={{ color: tone.muted }}
            >
              {eyebrow}
            </p>
          ) : null}
          <h1 className="mt-1 text-[34px] font-medium leading-[0.95] tracking-tight">
            <span className="block">{first}</span>
            {last ? <span className="block">{last}</span> : null}
          </h1>
          {role ? <p className="mt-2 text-sm">{role}</p> : null}
          {department?.url ? (
            <p className="mt-1 text-xs" style={{ color: tone.muted }}>
              {department.url}
            </p>
          ) : null}
          {location ? (
            <p className="mt-1 text-xs" style={{ color: tone.muted }}>
              {location}
            </p>
          ) : null}
          {bio ? (
            <p className="mt-2 line-clamp-3 text-xs leading-relaxed" style={{ color: tone.muted }}>
              {bio}
            </p>
          ) : null}
        </div>
        {showQr ? (
          <QrBlock
            qrValue={qrValue}
            form={form}
            colors={colors}
            caption={fieldCaption(form, "qr", "Scan to connect")}
            muted={tone.muted}
          />
        ) : null}
      </section>

      <div className="mt-4">
        {email ? (
          <ContactRow
            icon={<Mail className="h-4 w-4" />}
            label={email}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
        {phone ? (
          <ContactRow
            icon={<Phone className="h-4 w-4" />}
            label={phone}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
        {site ? (
          <ContactRow
            href={hrefFor(site)}
            icon={<Globe className="h-4 w-4" />}
            label={prettyUrl(site)}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
        {address ? (
          <ContactRow
            href={`https://maps.google.com/?q=${encodeURIComponent(address)}`}
            icon={<MapPin className="h-4 w-4" />}
            label={address}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
      </div>

      {links.length > 0 ? (
        <nav className="mt-3 flex flex-wrap gap-x-4 gap-y-2" aria-label="Social profiles">
          {links.map((row, index) => {
            const type = String(row.type || "link").toLowerCase();
            const url = (row.url || "").trim();
            return (
              <a
                key={`${type}-${index}`}
                href={url ? hrefFor(url) : undefined}
                className="inline-flex items-center gap-1 text-xs no-underline"
                style={{ color: tone.ink }}
              >
                {linkLabel(type, row.label)}
                <ArrowUpRight className="h-3 w-3" style={{ color: tone.muted }} />
              </a>
            );
          })}
        </nav>
      ) : null}

      <SaveButton
        form={form}
        fallback="Save my contact"
        accent={tone.accent}
        onAccent={tone.onAccent}
        onClick={onSaveContact}
        onConnect={onLeadCapture}
      />
    </article>
  );
}

export function Template47({
  form,
  qrValue,
  colors,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
}: TemplateProps) {
  const tone = palette(colors, BLUE_BG, BLUE_ACCENT);
  const name = form.full_name?.trim() || "Your name";
  const company = form.company_name?.trim() || "";
  const eventName = form.card_title?.trim() || "";
  const booth = form.bio?.trim() || "";
  const role = form.designation?.trim() || "";
  const location = form.location?.trim() || "";
  const email = form.work_email?.trim() || "";
  const phone = phoneText(form);
  const site = form.website?.trim() || "";
  const address = form.address?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const showEvent = Boolean(eventName || booth);
  const links = socialRows(form);
  const panel = mixHex(tone.accent, "#ffffff", 0.9);

  return (
    <article
      className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4 shadow-sm"
      style={{ background: tone.background, color: tone.ink }}
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <BrandMark logo={form.company_logo} accent={tone.accent}>
            <span className="h-3.5 w-3.5 rounded-[4px]" style={{ backgroundColor: tone.accent }} />
          </BrandMark>
          {form.company_logo ? null : (
            <p className="truncate text-sm tracking-tight">{company}</p>
          )}
        </div>
        {qrValue ? (
          <button
            type="button"
            aria-label="Share contact"
            className="flex h-8 w-8 items-center justify-center rounded-full"
            style={{ color: tone.muted }}
            onClick={() => shareCard(qrValue, name)}
          >
            <Share2 className="h-4 w-4" />
          </button>
        ) : null}
      </header>

      <div className="mt-4 flex items-stretch gap-3">
        <Portrait
          form={form}
          ink={tone.ink}
          className={cn("h-[168px] rounded-[22px]", showEvent || showQr ? "w-[148px]" : "w-full")}
        />
        {showEvent ? (
          <aside
            className="flex min-w-0 flex-1 flex-col justify-between rounded-[22px] p-3.5"
            style={{ backgroundColor: panel }}
          >
            <div>
              {booth && eventName ? (
                <p
                  className="text-[10px] font-medium uppercase tracking-[0.14em]"
                  style={{ color: tone.accent }}
                >
                  {eventName}
                </p>
              ) : null}
              <p
                className={cn("text-[11px]", booth && eventName ? "mt-3" : "")}
                style={{ color: tone.muted }}
              >
                {fieldCaption(form, "headline", "Meet me at")}
              </p>
              <p className="mt-0.5 line-clamp-3 text-xl font-medium leading-tight tracking-tight">
                {booth || eventName}
              </p>
            </div>
            {email ? (
              <a
                href={`mailto:${email}?subject=${encodeURIComponent(`Let's meet at ${booth || eventName}`)}`}
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium no-underline"
                style={{ color: tone.accent }}
              >
                Plan a visit
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </aside>
        ) : showQr ? (
          <div className="flex flex-1 items-center justify-center">
            <QrBlock
              qrValue={qrValue}
              form={form}
              colors={colors}
              caption={fieldCaption(form, "qr", "Scan to connect")}
              muted={tone.muted}
            />
          </div>
        ) : null}
      </div>

      <section
        className="mt-4 flex items-start gap-4 border-t pt-4"
        style={{ borderColor: tone.line }}
      >
        <div className="min-w-0 flex-1">
          <h1 className="text-[32px] font-medium leading-none tracking-tight">
            {name}
            <span style={{ color: tone.accent }}>.</span>
          </h1>
          {role ? <p className="mt-2 text-sm">{role}</p> : null}
          {company ? (
            <p className="mt-1 text-sm" style={{ color: tone.muted }}>
              {company}
            </p>
          ) : null}
          {location ? (
            <p className="mt-1 flex items-center gap-1 text-xs" style={{ color: tone.muted }}>
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{location}</span>
            </p>
          ) : null}
        </div>
        {showEvent && showQr ? (
          <QrBlock
            qrValue={qrValue}
            form={form}
            colors={colors}
            caption={fieldCaption(form, "qr", "Scan to connect")}
            muted={tone.muted}
          />
        ) : null}
      </section>

      <div className="mt-2">
        {email ? (
          <ContactRow
            icon={<Mail className="h-4 w-4" />}
            label={email}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
        {phone ? (
          <ContactRow
            icon={<Phone className="h-4 w-4" />}
            label={phone}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
        {site ? (
          <ContactRow
            href={hrefFor(site)}
            icon={<Globe className="h-4 w-4" />}
            label={prettyUrl(site)}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
        {address ? (
          <ContactRow
            href={`https://maps.google.com/?q=${encodeURIComponent(address)}`}
            icon={<MapPin className="h-4 w-4" />}
            label={address}
            ink={tone.ink}
            muted={tone.muted}
            line={tone.line}
          />
        ) : null}
      </div>

      {links.length > 0 ? (
        <nav className="mt-3 flex flex-wrap gap-x-4 gap-y-2" aria-label="Social profiles">
          {links.map((row, index) => {
            const type = String(row.type || "link").toLowerCase();
            const url = (row.url || "").trim();
            return (
              <a
                key={`${type}-${index}`}
                href={url ? hrefFor(url) : undefined}
                className="inline-flex items-center gap-1 text-xs font-medium no-underline"
                style={{ color: tone.accent }}
              >
                {linkLabel(type, row.label)}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            );
          })}
        </nav>
      ) : null}

      <SaveButton
        form={form}
        fallback="Save my contact"
        accent={tone.accent}
        onAccent={tone.onAccent}
        onClick={onSaveContact}
        onConnect={onLeadCapture}
      />
    </article>
  );
}

function bioLines(bio: string) {
  return bio
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function SocialNav({ form, color }: { form: BusinessCard; color: string }) {
  const links = socialRows(form);
  if (!links.length) return null;
  return (
    <nav className="mt-3 flex flex-wrap gap-x-4 gap-y-2" aria-label="Social profiles">
      {links.map((row, index) => {
        const type = String(row.type || "link").toLowerCase();
        const url = (row.url || "").trim();
        return (
          <a
            key={`${type}-${index}`}
            href={url ? hrefFor(url) : undefined}
            className="inline-flex items-center gap-1 text-xs font-medium no-underline"
            style={{ color }}
          >
            {linkLabel(type, row.label)}
            <ArrowUpRight className="h-3 w-3" />
          </a>
        );
      })}
    </nav>
  );
}

function ContactStack({
  form,
  ink,
  muted,
  line,
  iconColor,
}: {
  form: BusinessCard;
  ink: string;
  muted: string;
  line: string;
  iconColor: string;
}) {
  const email = form.work_email?.trim() || "";
  const phone = phoneText(form);
  const site = form.website?.trim() || "";
  const address = form.address?.trim() || "";
  if (!email && !phone && !site && !address) return null;
  return (
    <div className="mt-2">
      {email ? (
        <ContactRow
          icon={<Mail className="h-4 w-4" style={{ color: iconColor }} />}
          label={email}
          ink={ink}
          muted={muted}
          line={line}
        />
      ) : null}
      {phone ? (
        <ContactRow
          icon={<Phone className="h-4 w-4" style={{ color: iconColor }} />}
          label={phone}
          ink={ink}
          muted={muted}
          line={line}
        />
      ) : null}
      {site ? (
        <ContactRow
          href={hrefFor(site)}
          icon={<Globe className="h-4 w-4" style={{ color: iconColor }} />}
          label={prettyUrl(site)}
          ink={ink}
          muted={muted}
          line={line}
        />
      ) : null}
      {address ? (
        <ContactRow
          href={`https://maps.google.com/?q=${encodeURIComponent(address)}`}
          icon={<MapPin className="h-4 w-4" style={{ color: iconColor }} />}
          label={address}
          ink={ink}
          muted={muted}
          line={line}
        />
      ) : null}
    </div>
  );
}

function ShareButton({
  url,
  title,
  ink,
  border,
  className,
}: {
  url: string;
  title: string;
  ink: string;
  border: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={`Share ${title}'s contact`}
      onClick={() => void shareCard(url, title)}
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border",
        className,
      )}
      style={{ color: ink, borderColor: border }}
    >
      <Share2 className="h-3.5 w-3.5" />
    </button>
  );
}

export function Template48({
  form,
  qrValue,
  colors,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
}: TemplateProps) {
  const tone = palette(colors, CAMPUS_BG, CAMPUS_ACCENT);
  const name = form.full_name?.trim() || "Your name";
  const [first, ...rest] = name.split(/\s+/);
  const last = rest.join(" ");
  const company = form.company_name?.trim() || "";
  const role = form.designation?.trim() || "";
  const location = form.location?.trim() || "";
  const school = [company, location].filter(Boolean).join(" · ");
  const badge = form.card_title?.trim() || "Student";
  const lines = bioLines(form.bio?.trim() || "");
  const resumeTitle = lines.length > 1 ? lines[0] : "My next chapter.";
  const resumeBody = lines.length > 1 ? lines.slice(1).join(" ") : lines[0] || "";
  const site = form.website?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const sticker = (colors?.tertiary || "").trim() || CAMPUS_STICKER;
  const campusBlue = (colors?.secondary || "").trim() || "#355ED0";
  const panel = mixHex(campusBlue, tone.flat, 0.88);

  return (
    <article
      className="w-[380px] overflow-hidden rounded-2xl border-2 px-5 pb-5 pt-4"
      style={{
        background: tone.background,
        color: tone.ink,
        borderColor: tone.ink,
        boxShadow: `8px 8px 0 ${mixHex(tone.ink, tone.flat, 0.82)}`,
      }}
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-[15px] font-medium tracking-tight">
          <BrandMark logo={form.company_logo} accent={tone.accent}>
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
              <path
                d="M4 13 16 4l12 9v2H4v-2Zm2 4h20v11H6V17Zm4 3v5h4v-5h-4Zm8 0v5h4v-5h-4Z"
                fill="currentColor"
              />
            </svg>
          </BrandMark>
          {form.company_logo ? null : <span className="truncate">{company}</span>}
        </div>
        <ShareButton url={qrValue} title={name} ink={tone.ink} border={tone.ink} />
      </header>

      <section className="mt-6 flex items-start gap-4">
        <Portrait
          form={form}
          ink={tone.ink}
          className="h-[108px] w-[88px] shrink-0 -rotate-3 rounded-lg border-[3px]"
          style={{
            borderColor: tone.flat,
            outline: `2px solid ${tone.ink}`,
            boxShadow: `4px 4px 0 ${sticker}`,
          }}
        />
        <div className="min-w-0 pt-1">
          <span
            className="inline-block rotate-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            style={{ backgroundColor: sticker, borderColor: tone.ink, color: inkOn(sticker) }}
          >
            {badge}
          </span>
          <h1 className="mt-2 text-[30px] font-semibold leading-[0.95] tracking-tight">
            {first}
            {last ? (
              <>
                <br />
                {last}
              </>
            ) : null}
          </h1>
          {role ? <p className="mt-2 text-[13px] leading-snug">{role}</p> : null}
          {school ? (
            <p className="mt-1 text-[11px] leading-snug" style={{ color: tone.muted }}>
              {school}
            </p>
          ) : null}
        </div>
      </section>

      <section
        className="mt-5 grid items-center gap-3 rounded-lg border p-3"
        style={{
          backgroundColor: panel,
          borderColor: tone.ink,
          boxShadow: `4px 4px 0 ${mixHex(tone.ink, tone.flat, 0.8)}`,
          gridTemplateColumns: showQr ? "minmax(0,1fr) auto" : "minmax(0,1fr)",
        }}
      >
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-tight">{resumeTitle}</h2>
          {resumeBody ? (
            <p className="mt-1 text-[12px] leading-snug" style={{ color: tone.muted }}>
              {resumeBody}
            </p>
          ) : null}
          {site ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              <a
                href={hrefFor(site)}
                className="inline-flex items-center rounded-md border px-2 py-1.5 text-[11px] font-medium no-underline"
                style={{ backgroundColor: sticker, borderColor: tone.ink, color: inkOn(sticker) }}
              >
                View resume
              </a>
              <a
                href={hrefFor(site)}
                className="inline-flex items-center rounded-md border px-2 py-1.5 text-[11px] font-medium no-underline"
                style={{ backgroundColor: tone.flat, borderColor: tone.ink, color: tone.ink }}
              >
                Download PDF
              </a>
            </div>
          ) : null}
        </div>
        {showQr ? (
          <QrBlock
            qrValue={qrValue}
            form={form}
            colors={colors}
            caption={fieldCaption(form, "qr", "Scan to connect")}
            muted={tone.muted}
          />
        ) : null}
      </section>

      <ContactStack
        form={form}
        ink={tone.ink}
        muted={tone.muted}
        line={tone.line}
        iconColor={campusBlue}
      />
      <SocialNav form={form} color={campusBlue} />
      <SaveButton
        form={form}
        fallback="Save my contact"
        accent={tone.accent}
        onAccent={tone.onAccent}
        onClick={onSaveContact}
        onConnect={onLeadCapture}
      />
    </article>
  );
}

export function Template49({
  form,
  qrValue,
  colors,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
}: TemplateProps) {
  const tone = palette(colors, DAYMARK_BG, DAYMARK_ACCENT);
  const name = form.full_name?.trim() || "Your name";
  const company = form.company_name?.trim() || "";
  const role = form.designation?.trim() || "";
  const location = form.location?.trim() || "";
  const meta = [role, location].filter(Boolean).join(" · ");
  const kicker = form.card_title?.trim() || "";
  const lines = bioLines(form.bio?.trim() || "");
  const headline = lines[0] || "";
  const emphasis = lines[1] || "";
  const description = lines.slice(2).join(" ");
  const site = form.website?.trim() || "";
  const email = form.work_email?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const hero = (colors?.secondary || "").trim() || DAYMARK_PETROL;
  const heroInk = inkOn(hero);
  const heroMuted = mixHex(heroInk, hero, 0.45);
  const mark = (company || "d").trim().charAt(0).toLowerCase();

  return (
    <article
      className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4"
      style={{ background: tone.background, color: tone.ink }}
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-[18px] font-medium tracking-tight">
          {form.company_logo ? (
            <BrandMark logo={form.company_logo} accent={tone.accent}>
              {mark}
            </BrandMark>
          ) : (
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sm font-semibold"
              style={{ backgroundColor: hero, color: heroInk }}
            >
              {mark}.
            </span>
          )}
          {form.company_logo ? null : (
            <span className="truncate lowercase">{company}</span>
          )}
        </div>
        <ShareButton url={qrValue} title={name} ink={tone.ink} border={tone.line} />
      </header>

      <section className="mt-4 rounded-2xl px-4 py-4" style={{ backgroundColor: hero, color: heroInk }}>
        {kicker ? (
          <p className="text-[10px] font-medium uppercase tracking-[0.16em]" style={{ color: heroMuted }}>
            {kicker}
          </p>
        ) : null}
        {headline ? (
          <h1 className="mt-2 text-[30px] font-bold leading-[1.05] tracking-tight">
            {headline}
            {emphasis ? (
              <>
                <br />
                <em
                  className="mt-1 inline-block font-mono text-[17px] font-normal not-italic tracking-tight"
                  style={{ color: tone.accent }}
                >
                  {emphasis}
                </em>
              </>
            ) : null}
          </h1>
        ) : null}
        {description ? (
          <p className="mt-2 text-[12px] leading-snug" style={{ color: heroMuted }}>
            {description}
          </p>
        ) : null}
        <div className="mt-3 flex items-center justify-between gap-3">
          {site ? (
            <a
              href={hrefFor(site)}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[12px] font-medium no-underline"
              style={{ backgroundColor: tone.accent, color: tone.onAccent }}
            >
              Explore {company || "the product"}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          ) : (
            <span />
          )}
          <div
            className="w-[128px] shrink-0 rotate-1 rounded-md px-2 py-1.5"
            style={{ backgroundColor: tone.flat, color: tone.ink, boxShadow: `3px 3px 0 ${mixHex(hero, tone.flat, 0.55)}` }}
          >
            <div
              className="mb-1 flex items-center justify-between gap-1 whitespace-nowrap text-[7px] font-medium uppercase tracking-tight"
              style={{ color: tone.muted }}
            >
              <span>One step at a time</span>
              <span aria-hidden="true">...</span>
            </div>
            <div className="flex items-center gap-1.5 border-b py-1 text-[11px]" style={{ borderColor: tone.line }}>
              <span
                className="flex h-3.5 w-3.5 items-center justify-center rounded-sm"
                style={{ backgroundColor: hero, color: heroInk }}
              >
                <Check className="h-2.5 w-2.5" />
              </span>
              Find the idea
            </div>
            <div className="flex items-center gap-1.5 py-1 text-[11px]">
              <span className="h-3.5 w-3.5 rounded-sm border" style={{ borderColor: tone.muted }} />
              Build what&apos;s next
            </div>
          </div>
        </div>
      </section>

      <section className="mt-4 flex items-center justify-between gap-3 border-t pt-4" style={{ borderColor: tone.line }}>
        <div className="flex min-w-0 items-center gap-3">
          <Portrait form={form} ink={tone.ink} className="h-[68px] w-[56px] shrink-0 rounded-md" />
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{name}</h2>
            {meta ? (
              <p className="truncate text-[12px]" style={{ color: tone.muted }}>
                {meta}
              </p>
            ) : null}
            {email ? (
              <span
                className="mt-1 inline text-[12px] font-medium leading-snug cursor-default select-text"
                style={{ color: tone.ink }}
              >
                Let&apos;s build a{" "}
                <span className="whitespace-nowrap">
                  connection
                  <ArrowUpRight className="ml-0.5 inline-block h-3 w-3 align-[-2px]" />
                </span>
              </span>
            ) : null}
          </div>
        </div>
        {showQr ? (
          <QrBlock
            qrValue={qrValue}
            form={form}
            colors={colors}
            caption={fieldCaption(form, "qr", "Scan to connect")}
            muted={tone.muted}
          />
        ) : null}
      </section>

      <ContactStack
        form={form}
        ink={tone.ink}
        muted={tone.muted}
        line={tone.line}
        iconColor={mixHex(tone.accent, tone.ink, 0.35)}
      />
      <SocialNav form={form} color={mixHex(tone.accent, tone.ink, 0.35)} />
      <SaveButton
        form={form}
        fallback="Save my contact"
        accent={tone.accent}
        onAccent={tone.onAccent}
        onClick={onSaveContact}
        onConnect={onLeadCapture}
      />
    </article>
  );
}

export function Template50({
  form,
  qrValue,
  colors,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
}: TemplateProps) {
  const tone = palette(colors, FORMA_BG, FORMA_ACCENT);
  const individual = useIndividualCard();
  const name = form.full_name?.trim() || "Your name";
  const company = form.company_name?.trim() || "";
  const role = form.designation?.trim() || "";
  const location = form.location?.trim() || "";
  const bio = form.bio?.trim() || "";
  const descriptor = [company, bio].filter(Boolean).join(" · ");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const lime = (colors?.tertiary || "").trim() || FORMA_LIME;
  const cover = avatarPhotoSrcForDisplay(form.banner_image_url || "");
  const socialLabel = fieldCaption(form, "social", "Explore & connect");
  const logo = avatarPhotoSrcForDisplay(form.company_logo || "");

  return (
    <article
      className="w-[380px] overflow-hidden rounded-[28px]"
      style={{ background: tone.background, color: tone.ink }}
    >
      <header className="relative h-[168px] overflow-hidden">
        {cover ? (
          <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(160deg, ${tone.accent} 0%, ${mixHex(tone.accent, tone.flat, 0.4)} 100%)`,
            }}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: "linear-gradient(180deg, rgba(48,33,63,0.5), transparent 68%, rgba(48,33,63,0.1))",
          }}
        />
        <div className="relative flex items-start justify-between px-5 pt-4 text-white">
          <div className="flex min-w-0 items-center gap-2 text-[15px] lowercase tracking-tight">
            {logo ? (
              <img src={logo} alt="" className="h-7 w-7 rounded-md object-cover" />
            ) : (
              <span className="grid -rotate-12 grid-cols-2 gap-0.5" aria-hidden="true">
                <i className="block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: lime }} />
                <i className="block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: lime }} />
                <i className="block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: lime }} />
                <i className="block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: lime }} />
              </span>
            )}
            <span className="truncate">{company || "forma studio"}</span>
          </div>
          <ShareButton
            url={qrValue}
            title={name}
            ink="#ffffff"
            border="rgba(255,255,255,0.35)"
            className="bg-black/25 backdrop-blur-sm"
          />
        </div>
      </header>

      <section className="px-5 pb-5">
        <div className="relative z-10 -mt-[72px]">
          <Portrait
            form={form}
            ink={tone.ink}
            className="h-[144px] w-[144px] rounded-2xl border-[6px]"
            imageClassName="object-[center_18%]"
            style={{ borderColor: tone.flat }}
          />
        </div>
        <div
          className="mt-3 grid items-start gap-3"
          style={{ gridTemplateColumns: showQr ? "minmax(0,1fr) auto" : "minmax(0,1fr)" }}
        >
          <div className="min-w-0">
            <h1 className="text-[28px] font-medium leading-none tracking-tight">{name}</h1>
            {location ? (
              <p className="mt-2 flex items-center gap-1.5 text-[12px]" style={{ color: tone.muted }}>
                <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone.accent }} />
                {location}
              </p>
            ) : null}
            {role ? <p className="mt-3 text-[13px]">{role}</p> : null}
            {descriptor ? (
              <p className="mt-1 max-w-[220px] text-[12px] leading-snug" style={{ color: tone.muted }}>
                {descriptor}
              </p>
            ) : null}
          </div>
          {showQr ? (
            <QrBlock
              qrValue={qrValue}
              form={form}
              colors={colors}
              caption={fieldCaption(form, "qr", "Scan to save")}
              muted={tone.muted}
            />
          ) : null}
        </div>

        <ContactStack
          form={form}
          ink={tone.ink}
          muted={tone.muted}
          line={tone.line}
          iconColor={tone.accent}
        />

        <div className="mt-4">
          <p className="mb-1 text-[11px]" style={{ color: tone.muted }}>
            {socialLabel}
          </p>
          <SocialNav form={form} color={tone.ink} />
        </div>

        <button
          type="button"
          onClick={onSaveContact}
          className="mt-4 flex w-full items-center justify-between rounded-lg py-1.5 pl-4 pr-1.5 text-sm font-medium"
          style={{ backgroundColor: tone.accent, color: tone.onAccent }}
        >
          <span className="truncate">{individual ? saveContactLabel(form, "Save my contact") : buttonLabel(form, "Save my contact")}</span>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
            style={{ backgroundColor: lime, color: inkOn(lime) }}
          >
            <Download className="h-4 w-4" />
          </span>
        </button>
        <IndividualConnect form={form}>
          <button
            type="button"
            onClick={onLeadCapture}
            className="mt-2 flex h-11 w-full items-center justify-center rounded-lg text-sm font-medium"
            style={{ backgroundColor: tone.onAccent, color: tone.accent }}
          >
            {connectButtonLabel(form)}
          </button>
        </IndividualConnect>
      </section>
    </article>
  );
}
