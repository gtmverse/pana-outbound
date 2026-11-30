import {
  ArrowUpRight,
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

export const NEXT_CARD_PREVIEWS: Record<string, Partial<BusinessCard>> = {
  "template-51": {
    full_name: "Dr. Amina Okafor",
    designation: "Director of Human-Centered AI",
    company_name: "HumanKind Lab",
    card_title: "Human Futures Summit 2026",
    bio: "12 Nov · 10:30 AM\nMain stage",
    location: "London",
    work_email: "amina@humankind.example",
    phone_country_code: "+44",
    phone_number: "20 7946 0138",
    website: "humankind.example",
    avatar_url: "/card-art/sophia-portrait.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-52": {
    full_name: "Maya Brooks",
    designation: "Freelance Brand & Web Designer",
    company_name: "Maya Brooks",
    card_title: "Independent designer / Bristol",
    bio: "A little strategy.\nA lot of personality.\nThoughtful brands.\nDistinctive websites.",
    location: "Working worldwide",
    work_email: "hello@mayabrooks.example",
    phone_country_code: "+44",
    phone_number: "7700 900163",
    website: "mayabrooks.example",
    avatar_url: "/card-art/charlotte-booth.jpg",
    social_links: [
      { type: "hours", label: "Hours", url: "Available for projects" },
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-53": {
    full_name: "Luca Moretti",
    designation: "Architect & Studio Founder",
    company_name: "Moretti Atelier",
    card_title: "Spaces with a human touch",
    location: "Milan, Italy",
    work_email: "luca@morettiatelier.example",
    phone_country_code: "+39",
    phone_number: "02 0000 0124",
    website: "morettiatelier.example",
    avatar_url: "/card-art/glen-arch.jpg",
    banner_image_url: "/card-art/studio-hero.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-54": {
    full_name: "Daniel Park",
    designation: "Product Designer & Founder",
    company_name: "Orbit Works",
    card_title: "Founders Summit\nLondon 2026",
    bio: "Product builders, Founders, Potential collaborators\nLet's talk product ideas, thoughtful design, and what we could build together.",
    location: "London, United Kingdom",
    work_email: "daniel@orbitworks.example",
    phone_country_code: "+44",
    phone_number: "20 7946 0124",
    website: "orbitworks.example",
    avatar_url: "/card-art/vj-sidhu.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-55": {
    full_name: "Alex Morgan",
    designation: "Founder & Creative Director",
    company_name: "Pana Olai",
    bio: "Thoughtful brands.\nHuman connections.",
    location: "San Francisco, CA",
    work_email: "alex@morganstudio.example",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "morganstudio.example",
    avatar_url: "/card-art/rachel-cobalt.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-56": {
    full_name: "Claire Dubois",
    designation: "Senior Account Executive",
    company_name: "Relay CRM",
    bio: "See Relay in action.\nA 20-minute walkthrough, tailored to your team.",
    work_email: "claire@relaycrm.example",
    phone_country_code: "+33",
    phone_number: "1 00 00 01 42",
    website: "relaycrm.example",
    avatar_url: "/card-art/olivia-rose.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "twitter", label: "Twitter/X", url: "https://x.com/your-profile" },
    ],
  },
  "template-57": {
    full_name: "Sofia Reyes",
    designation: "Founder & Creative Consultant",
    company_name: "Solana Studio",
    card_title: "Strategy · Design · People",
    location: "Los Angeles, CA",
    work_email: "sofia@solanastudio.example",
    phone_country_code: "+1",
    phone_number: "(310) 555-0136",
    website: "solanastudio.example",
    avatar_url: "/card-art/studio-portrait.png",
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
    accent,
    onAccent: inkOn(accent),
  };
}

function bioLines(bio: string) {
  return bio
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function splitName(name: string) {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: name, last: "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

function socialRows(form: BusinessCard) {
  return (form.social_links || []).filter((row) => {
    const type = String(row.type || "link").toLowerCase();
    if (STRUCTURAL_LINKS.has(type)) return false;
    return Boolean((row.url || "").trim() || (row.label || "").trim());
  });
}

function linkText(form: BusinessCard, type: string) {
  const row = (form.social_links || []).find(
    (item) => String(item.type || "").toLowerCase() === type,
  );
  return (row?.url || row?.label || "").trim();
}

function linkLabel(type: string, label?: string) {
  const custom = (label || "").trim();
  if (custom && custom.toLowerCase() !== type) return custom;
  const known: Record<string, string> = {
    linkedin: "LinkedIn",
    instagram: "Instagram",
    behance: "Behance",
    twitter: "X",
    x: "X",
    github: "GitHub",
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
  const digits = `${form.phone_country_code || ""}${form.phone_number || ""}`.replace(/[^\d+]/g, "");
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
        <div className="flex h-full w-full items-center justify-center text-xl font-medium" style={{ color: ink }}>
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
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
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
        <ContactRow icon={<Mail className="h-4 w-4" style={{ color: iconColor }} />} label={email} ink={ink} muted={muted} line={line} />
      ) : null}
      {phone ? (
        <ContactRow icon={<Phone className="h-4 w-4" style={{ color: iconColor }} />} label={phone} ink={ink} muted={muted} line={line} />
      ) : null}
      {site ? (
        <ContactRow href={hrefFor(site)} icon={<Globe className="h-4 w-4" style={{ color: iconColor }} />} label={prettyUrl(site)} ink={ink} muted={muted} line={line} />
      ) : null}
      {address ? (
        <ContactRow href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} icon={<MapPin className="h-4 w-4" style={{ color: iconColor }} />} label={address} ink={ink} muted={muted} line={line} />
      ) : null}
    </div>
  );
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

function SaveBar({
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
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 items-center justify-between rounded-xl px-4 py-3 text-sm font-medium"
          style={{ backgroundColor: accent, color: onAccent }}
        >
          <span className="truncate">{label}</span>
          <Download className="h-4 w-4 shrink-0" />
        </button>
        <button
          type="button"
          onClick={onConnect}
          className="flex min-w-0 items-center justify-center rounded-xl px-3 py-3 text-sm font-medium"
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
      className="mt-4 flex w-full items-center justify-between rounded-xl px-4 py-3 text-sm font-medium"
      style={{ backgroundColor: accent, color: onAccent }}
    >
      <span className="truncate">{label}</span>
      <Download className="h-4 w-4 shrink-0" />
    </button>
  );
}

function QrBlock({
  qrValue,
  form,
  colors,
  caption,
  muted,
  size = 84,
}: {
  qrValue: string;
  form: BusinessCard;
  colors?: CardColors;
  caption: string;
  muted: string;
  size?: number;
}) {
  return (
    <figure className="m-0 flex shrink-0 flex-col items-center gap-1.5">
      <div className="overflow-hidden rounded-lg bg-white p-1.5">
        <CardQr
          value={qrValue}
          form={form}
          colors={colors || { background: "#ffffff", primary: "#111111", secondary: "#666666", tertiary: "#ffffff" }}
          size={size}
        />
      </div>
      <figcaption className="text-[9px] font-medium uppercase tracking-[0.14em]" style={{ color: muted }}>
        {caption}
      </figcaption>
    </figure>
  );
}

function ShareButton({ url, title, ink, border }: { url: string; title: string; ink: string; border: string }) {
  return (
    <button
      type="button"
      aria-label={`Share ${title}'s contact`}
      onClick={() => void shareCard(url, title)}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border"
      style={{ color: ink, borderColor: border }}
    >
      <Share2 className="h-3.5 w-3.5" />
    </button>
  );
}

function useCard(form: BusinessCard) {
  const name = form.full_name?.trim() || "Your name";
  return {
    name,
    ...splitName(name),
    company: form.company_name?.trim() || "",
    role: form.designation?.trim() || "",
    location: form.location?.trim() || "",
    site: form.website?.trim() || "",
  };
}

export function Template51({ form, qrValue, colors, onSaveContact, onLeadCapture, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#FFFEEE", "#DDE688");
  const card = useCard(form);
  const session = form.card_title?.trim() || "";
  const meta = bioLines(form.bio?.trim() || "");
  const place = [card.company, card.location].filter(Boolean).join(" · ");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const icon = (colors?.secondary || "").trim() || "#757F3D";
  const badge = "Speaker";

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4" style={{ background: tone.background, color: tone.ink }}>
      <header className="flex items-center justify-between gap-3">
        <span className="truncate text-[15px] font-medium lowercase tracking-tight">{card.company || "your lab"}</span>
        <span className="rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide" style={{ backgroundColor: mixHex(tone.accent, tone.flat, 0.35), color: tone.ink }}>
          {badge}
        </span>
      </header>
      <section className="mt-5 grid items-center gap-4" style={{ gridTemplateColumns: showQr ? "132px minmax(0,1fr)" : "minmax(0,1fr)" }}>
        {showQr ? (
          <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.muted} size={108} />
        ) : null}
        <div className="min-w-0">
          <Portrait form={form} ink={tone.ink} className="h-[72px] w-[72px] rounded-xl" imageClassName="object-[center_18%]" />
          <h1 className="mt-3 text-[22px] font-semibold leading-tight tracking-tight">{card.name}</h1>
          {card.role ? <p className="mt-1 text-[13px] leading-snug">{card.role}</p> : null}
          {place ? <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>{place}</p> : null}
        </div>
      </section>
      {session || meta.length ? (
        <section className="mt-4 rounded-xl px-3 py-3" style={{ backgroundColor: mixHex(tone.accent, tone.flat, 0.72) }}>
          <p className="text-[10px] font-medium uppercase tracking-[0.14em]" style={{ color: tone.muted }}>Speaking at</p>
          {session ? <h2 className="mt-1 text-lg font-semibold leading-tight">{session}</h2> : null}
          {meta.length ? (
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px]" style={{ color: tone.muted }}>
              {meta.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </p>
          ) : null}
        </section>
      ) : null}
      {card.site ? (
        <a href={hrefFor(card.site)} className="mt-3 inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-[13px] font-medium no-underline" style={{ borderColor: tone.line, color: tone.ink }}>
          View my session
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      ) : null}
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={icon} />
      <SocialNav form={form} color={icon} />
      <SaveBar form={form} fallback="Save my contact" accent={tone.accent} onAccent={tone.onAccent} onClick={onSaveContact} onConnect={onLeadCapture} />
    </article>
  );
}

export function Template52({ form, qrValue, colors, onSaveContact, onLeadCapture, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#FFF9F8", "#292529");
  const card = useCard(form);
  const lines = bioLines(form.bio?.trim() || "");
  const note = lines.slice(0, 2);
  const work = lines.slice(2);
  const label = form.card_title?.trim() || "";
  const available = linkText(form, "hours");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const rose = (colors?.secondary || "").trim() || "#A96D83";

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4" style={{ background: tone.background, color: tone.ink }}>
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-[16px] lowercase">
          <span className="font-serif text-lg italic" style={{ color: rose }}>{(card.company || card.first || "m").slice(0, 1).toLowerCase()}.</span>
          <span className="truncate">{card.company || card.name}</span>
        </div>
        <ShareButton url={qrValue} title={card.name} ink={tone.ink} border={tone.line} />
      </header>
      {label ? (
        <p className="mt-4 text-[10px] font-medium uppercase tracking-[0.14em]" style={{ color: tone.muted }}>{label}</p>
      ) : null}
      <section className="relative mt-3 flex items-end gap-3">
        <div className="relative shrink-0">
          <Portrait
            form={form}
            ink={tone.ink}
            className="h-[132px] w-[112px] -rotate-3 rounded-t-[56px] rounded-b-md"
            imageClassName="object-[center_18%]"
            style={{ boxShadow: `6px 6px 0 ${mixHex(rose, tone.flat, 0.45)}` }}
          />
          {note.length ? (
            <p className="absolute -bottom-2 -left-1 max-w-[120px] -rotate-3 rounded-md px-2 py-1 font-serif text-[11px] italic leading-tight" style={{ backgroundColor: tone.flat, color: rose }}>
              {note.map((line) => (
                <span key={line} className="block">{line}</span>
              ))}
            </p>
          ) : null}
        </div>
        <div className="min-w-0 pb-2">
          <h1 className="font-serif text-[40px] font-medium leading-[0.88] tracking-tight">
            {card.first}
            {card.last ? (
              <>
                <br />
                {card.last}
                <span style={{ color: rose }}>.</span>
              </>
            ) : null}
          </h1>
          {card.role ? <p className="mt-2 text-[13px] leading-snug">{card.role}</p> : null}
          {card.location ? <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>{card.location}</p> : null}
        </div>
      </section>
      {available ? (
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]" style={{ borderColor: mixHex(rose, tone.flat, 0.4), backgroundColor: mixHex(rose, tone.flat, 0.82) }}>
          <i className="block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: rose }} />
          {available}
        </p>
      ) : null}
      <section className="mt-4 grid items-center gap-3 border-y py-4" style={{ borderColor: tone.line, gridTemplateColumns: showQr ? "72px minmax(0,1fr) auto" : "72px minmax(0,1fr)" }}>
        <div className="flex h-[78px] w-[64px] rotate-2 flex-col items-center justify-between rounded-sm px-1 py-1.5 text-center" style={{ backgroundColor: mixHex(rose, tone.flat, 0.8), boxShadow: `3px 3px 0 ${mixHex(rose, tone.flat, 0.55)}` }}>
          <span className="text-[8px] uppercase tracking-wide" style={{ color: tone.muted }}>Fieldnotes</span>
          <span className="text-2xl" style={{ color: rose }} aria-hidden="true">✳</span>
          <span className="text-[8px]" style={{ color: tone.muted }}>Practice</span>
        </div>
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-[0.12em]" style={{ color: tone.muted }}>A peek inside my practice</p>
          {work.length ? (
            <h2 className="mt-1 font-serif text-[18px] font-medium leading-tight">
              {work.map((line) => (
                <span key={line} className="block">{line}</span>
              ))}
            </h2>
          ) : null}
          {card.site ? (
            <a href={hrefFor(card.site)} className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium no-underline" style={{ color: tone.ink }}>
              Explore my portfolio
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
        {showQr ? <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.muted} size={72} /> : null}
      </section>
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={tone.ink} />
      <SocialNav form={form} color={tone.ink} />
      <SaveBar form={form} fallback="Save my contact" accent={tone.accent} onAccent={tone.onAccent} onClick={onSaveContact} onConnect={onLeadCapture} />
    </article>
  );
}

export function Template53({ form, qrValue, colors, onSaveContact, onLeadCapture, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#FAF7F0", "#4F241F");
  const card = useCard(form);
  const eyebrow = form.card_title?.trim() || form.bio?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const cover = avatarPhotoSrcForDisplay(form.banner_image_url || "");

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px]" style={{ background: tone.background, color: tone.ink }}>
      <header className="relative h-[148px] overflow-hidden">
        {cover ? (
          <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0" style={{ background: `linear-gradient(160deg, ${tone.accent}, ${mixHex(tone.accent, tone.flat, 0.35)})` }} />
        )}
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(48,39,34,0.45), transparent 70%)" }} />
        <div className="relative flex items-start justify-between px-5 pt-4 text-white">
          <span className="truncate text-[15px] lowercase">{card.company || "atelier"}</span>
          <ShareButton url={qrValue} title={card.name} ink="#ffffff" border="rgba(255,255,255,0.4)" />
        </div>
      </header>
      <section className="px-5 pb-5">
        <div className="relative z-10 -mt-9">
          <Portrait
            form={form}
            ink={tone.ink}
            className="h-[84px] w-[84px] rounded-full border-4"
            imageClassName="object-[center_18%]"
            style={{ borderColor: tone.flat }}
          />
        </div>
        <div className="mt-3 grid items-start gap-3" style={{ gridTemplateColumns: showQr ? "minmax(0,1fr) auto" : "minmax(0,1fr)" }}>
          <div className="min-w-0">
            {eyebrow ? <p className="text-[12px]" style={{ color: tone.muted }}>{eyebrow}</p> : null}
            <h1 className="mt-1 text-[28px] font-medium leading-none tracking-tight">
              {card.first}
              {card.last ? <span className="mt-1 block">{card.last}</span> : null}
            </h1>
            {card.role ? <p className="mt-3 text-[13px]">{card.role}</p> : null}
            {card.company ? <p className="mt-1 text-[13px]" style={{ color: tone.muted }}>{card.company}</p> : null}
            {card.location ? (
              <p className="mt-1 flex items-center gap-1 text-[12px]" style={{ color: tone.muted }}>
                <MapPin className="h-3 w-3" />
                {card.location}
              </p>
            ) : null}
          </div>
          {showQr ? <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.muted} /> : null}
        </div>
        <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={tone.accent} />
        <SocialNav form={form} color={tone.accent} />
        <SaveBar form={form} fallback="Save my contact" accent={tone.accent} onAccent={tone.onAccent} onClick={onSaveContact} onConnect={onLeadCapture} />
      </section>
    </article>
  );
}

export function Template54({ form, qrValue, colors, onSaveContact, onLeadCapture, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#111826", "#A184CF");
  const card = useCard(form);
  const event = bioLines(form.card_title?.trim() || "");
  const lines = bioLines(form.bio?.trim() || "");
  const chipSource = lines[0]?.includes(",") ? lines[0] : "";
  const chips = chipSource.split(",").map((item) => item.trim()).filter(Boolean);
  const note = (chipSource ? lines.slice(1) : lines).join(" ");
  const place = [card.company, card.location].filter(Boolean).join(" · ");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4" style={{ background: tone.background, color: tone.ink }}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[15px] lowercase tracking-tight">{card.company || "orbit works"}</p>
          {event[0] ? (
            <p className="mt-3 text-[22px] font-medium leading-tight tracking-tight">
              {event[0]}
              {event[1] ? <span className="mt-0.5 block text-[15px] font-normal" style={{ color: tone.accent }}>{event[1]}</span> : null}
            </p>
          ) : null}
        </div>
        <ShareButton url={qrValue} title={card.name} ink={tone.ink} border="rgba(255,255,255,0.2)" />
      </header>
      <section className="mt-4 flex items-center gap-3">
        <Portrait form={form} ink={tone.ink} className="h-[72px] w-[72px] shrink-0 rounded-2xl" imageClassName="object-[center_18%]" />
        <div className="min-w-0">
          <h1 className="text-[22px] font-medium leading-tight">{card.name}</h1>
          {card.role ? <p className="mt-1 text-[13px]">{card.role}</p> : null}
          {place ? <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>{place}</p> : null}
          <span className="mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide" style={{ backgroundColor: tone.accent, color: tone.onAccent }}>
            Attendee
          </span>
        </div>
      </section>
      {chips.length || note ? (
        <section className="mt-4">
          <p className="text-[13px] font-medium">I&apos;m here to meet</p>
          {chips.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <span key={chip} className="rounded-md border px-2 py-1 text-[12px]" style={{ borderColor: "rgba(255,255,255,0.16)", color: tone.ink }}>
                  {chip}
                </span>
              ))}
            </div>
          ) : null}
          {note ? <p className="mt-2 text-[12px] leading-snug" style={{ color: tone.muted }}>{note}</p> : null}
        </section>
      ) : null}
      <section className="mt-4 flex items-center justify-between gap-3 rounded-xl border px-3 py-3" style={{ borderColor: "rgba(255,255,255,0.12)", backgroundColor: "rgba(255,255,255,0.04)" }}>
        <div>
          <p className="text-[16px] font-medium">Let&apos;s stay connected.</p>
          <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>Save my details before we meet.</p>
        </div>
        {showQr ? <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to save")} muted={tone.muted} size={72} /> : null}
      </section>
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line="rgba(255,255,255,0.12)" iconColor={tone.accent} />
      <SocialNav form={form} color={tone.ink} />
      <SaveBar form={form} fallback="Save my contact" accent={tone.accent} onAccent={tone.onAccent} onClick={onSaveContact} onConnect={onLeadCapture} />
    </article>
  );
}

export function Template55({ form, qrValue, colors, onSaveContact, onLeadCapture, hideQr, suppressCardQr }: TemplateProps) {
  const individual = useIndividualCard();
  const tone = palette(colors, "#F4ECE3", "#FF5B37");
  const card = useCard(form);
  const lines = bioLines(form.bio?.trim() || "");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const words = (card.company || "Pana Olai").split(/\s+/);
  const brandTop = words[0] || "pana";
  const brandBottom = words.slice(1).join(" ") || "";

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4" style={{ background: tone.background, color: tone.ink }}>
      <header className="flex items-start justify-between">
        <p className="text-[18px] font-semibold lowercase leading-[0.95] tracking-tight">
          {brandTop}
          {brandBottom ? <span className="block">{brandBottom}</span> : null}
        </p>
        <ShareButton url={qrValue} title={card.name} ink={tone.ink} border={tone.line} />
      </header>
      <section className="relative mt-4 min-h-[108px]">
        <Portrait
          form={form}
          ink={tone.ink}
          className="absolute left-0 top-0 h-[112px] w-[104px] rotate-6 rounded-md"
          imageClassName="object-[center_22%]"
          style={{ boxShadow: `0 8px 18px ${mixHex(tone.ink, tone.flat, 0.82)}` }}
        />
        <h1 className="pl-[124px] pt-6 text-[32px] font-medium leading-[0.9] tracking-tight">
          {card.first}
          {card.last ? (
            <span className="block">
              {card.last}
              <span style={{ color: tone.accent }}>.</span>
            </span>
          ) : null}
        </h1>
      </section>
      {card.role ? <p className="mt-4 text-[14px]">{card.role}</p> : null}
      {card.location ? <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>{card.location}</p> : null}
      <section className="mt-4 flex items-end justify-between gap-3 border-y py-4" style={{ borderColor: tone.line }}>
        {lines.length ? (
          <p className="font-serif text-[22px] leading-tight">
            {lines.map((line) => (
              <span key={line} className="block">{line}</span>
            ))}
          </p>
        ) : <span />}
        {showQr ? <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.accent} size={84} /> : null}
      </section>
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={tone.accent} />
      <SocialNav form={form} color={tone.ink} />
      <button
        type="button"
        onClick={onSaveContact}
        className="mt-4 flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left"
        style={{ backgroundColor: tone.ink, color: tone.flat }}
      >
        <span>
          <strong className="block text-sm font-semibold">{individual ? saveContactLabel(form, "Keep the connection.") : buttonLabel(form, "Keep the connection.")}</strong>
          <small className="text-[11px] opacity-70">Save to your contacts</small>
        </span>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg" style={{ backgroundColor: tone.accent, color: inkOn(tone.accent) }}>
          <Download className="h-4 w-4" />
        </span>
      </button>
      <IndividualConnect form={form}>
        <button
          type="button"
          onClick={onLeadCapture}
          className="mt-2 flex h-11 w-full items-center justify-center rounded-2xl text-sm font-medium"
          style={{ backgroundColor: tone.accent, color: inkOn(tone.accent) }}
        >
          {connectButtonLabel(form)}
        </button>
      </IndividualConnect>
    </article>
  );
}

export function Template56({ form, qrValue, colors, onSaveContact, onLeadCapture, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#F2FCF7", "#B82162");
  const card = useCard(form);
  const lines = bioLines(form.bio?.trim() || "");
  const headline = lines[0] || "";
  const detail = lines.slice(1).join(" ");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4" style={{ background: tone.background, color: tone.ink }}>
      <header className="flex items-center justify-between gap-3">
        <span className="truncate text-[16px] lowercase tracking-tight">{card.company || "relay"}</span>
        <ShareButton url={qrValue} title={card.name} ink={tone.accent} border={tone.line} />
      </header>
      <section className="mt-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[34px] font-medium leading-[0.92] tracking-tight">
            {card.first}
            {card.last ? <span className="block">{card.last}</span> : null}
          </h1>
          {card.role ? <p className="mt-2 text-[13px]" style={{ color: tone.muted }}>{card.role}</p> : null}
        </div>
        <Portrait form={form} ink={tone.ink} className="h-[92px] w-[78px] shrink-0 rounded-2xl" imageClassName="object-[center_18%]" style={{ borderColor: tone.line }} />
      </section>
      {headline || detail || showQr ? (
        <section className="mt-4 flex items-center justify-between gap-3 rounded-2xl px-3 py-3" style={{ backgroundColor: mixHex(tone.accent, tone.flat, 0.88) }}>
          <div className="min-w-0">
            {headline ? <h2 className="text-[18px] font-medium leading-tight">{headline}</h2> : null}
            {detail ? <p className="mt-1 text-[12px] leading-snug" style={{ color: tone.muted }}>{detail}</p> : null}
            {card.site ? (
              <a href={hrefFor(card.site)} className="mt-3 inline-flex items-center gap-1 rounded-lg px-3 py-2 text-[12px] font-medium no-underline" style={{ backgroundColor: tone.accent, color: tone.onAccent }}>
                Book a demo
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
          {showQr ? <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.muted} size={76} /> : null}
        </section>
      ) : null}
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={tone.accent} />
      <SocialNav form={form} color={tone.accent} />
      <SaveBar form={form} fallback="Save my contact" accent={tone.accent} onAccent={tone.onAccent} onClick={onSaveContact} onConnect={onLeadCapture} />
    </article>
  );
}

export function Template57({ form, qrValue, colors, onSaveContact, onLeadCapture, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#FFFDF8", "#B95135");
  const card = useCard(form);
  const eyebrow = form.card_title?.trim() || "";
  const place = [card.company, card.location].filter(Boolean).join(" · ");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4" style={{ background: tone.background, color: tone.ink }}>
      <header className="flex items-center justify-between gap-3">
        <span className="truncate text-[15px] lowercase tracking-tight">{card.company || "studio"}</span>
        <ShareButton url={qrValue} title={card.name} ink={tone.ink} border={tone.line} />
      </header>
      <section className="mt-4 grid items-end gap-3" style={{ gridTemplateColumns: showQr ? "minmax(0,1fr) auto" : "minmax(0,1fr)" }}>
        <Portrait form={form} ink={tone.ink} className="h-[168px] w-full rounded-2xl" imageClassName="object-[center_18%]" />
        {showQr ? (
          <div className="pb-1 text-center">
            <p className="mb-1 text-[9px] font-medium uppercase tracking-[0.14em]" style={{ color: tone.accent }}>Let&apos;s connect</p>
            <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to save")} muted={tone.muted} size={84} />
          </div>
        ) : null}
      </section>
      <section className="mt-4">
        {eyebrow ? <p className="font-mono text-[11px] uppercase tracking-[0.14em]" style={{ color: tone.accent }}>{eyebrow}</p> : null}
        <h1 className="mt-1 text-[32px] font-medium leading-none tracking-tight">{card.name}</h1>
        {card.role ? <p className="mt-2 text-[14px] font-medium">{card.role}</p> : null}
        {place ? <p className="mt-1 text-[13px]" style={{ color: tone.muted }}>{place}</p> : null}
      </section>
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={tone.accent} />
      <SocialNav form={form} color={tone.accent} />
      <SaveBar form={form} fallback="Save my contact" accent={tone.accent} onAccent={tone.onAccent} onClick={onSaveContact} onConnect={onLeadCapture} />
    </article>
  );
}
