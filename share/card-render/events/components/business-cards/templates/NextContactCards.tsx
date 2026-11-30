// Vendored from frontend/components/business-cards/templates/NextContactCards.tsx by scripts/sync-card-render.sh — do not edit here.
import {
  ArrowUpRight,
  Download,
  Globe,
  Mail,
  MapPin,
  Phone,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { avatarPhotoSrcForDisplay } from "@/card-render/events/lib/avatar-photo-url";
import { cn } from "@/card-render/events/lib/utils";
import {
  connectButtonLabel,
  saveContactLabel,
  showConnectAction,
} from "../individualCardActions";
import {
  fieldCaption,
  inkOn,
  mixHex,
  shellBackground,
  shellFlat,
} from "../color-palettes";
import CardQr from "./CardQr";
import { CompanyLogoMark, roleWithCompany } from "./CardLogo";
import type { BusinessCard, CardColors, TemplateProps } from "../types";
import { linkText as linkDisplayText } from "../linkDisplay";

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
    company_name: "Pana Outbound",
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
  "template-70": {
    full_name: "Alex Morgan",
    designation: "Founder & Creative Director",
    company_name: "Afterhours Studio",
    card_title: "October 31 · You’re in good company",
    bio: "Good ideas.\nWicked company.",
    location: "San Francisco",
    work_email: "alex@afterhours.example",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "afterhours.example",
    avatar_url: "/card-art/afterhours-portrait.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-71": {
    full_name: "Noah Williams",
    designation: "Computer Science Undergraduate",
    company_name: "Northbridge University",
    card_title: "Class of 2027",
    location: "Open to internships",
    work_email: "noah@student.example",
    phone_country_code: "+44",
    phone_number: "7700 900142",
    website: "noahwilliams.example",
    avatar_url: "/card-art/neon-campus-portrait.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "github", label: "GitHub", url: "https://github.com/your-profile" },
    ],
  },
  "template-72": {
    full_name: "Sam Rivera Castellanos",
    designation: "Partnerships Lead",
    company_name: "Pana Outbound",
    work_email: "sam@pana.example",
    phone_country_code: "+1",
    phone_number: "(415) 555-0172",
    website: "pana.example",
    avatar_url: "/card-art/pana-halloween-portrait.jpg",
    social_links: [
      { type: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/in/your-profile" },
      { type: "instagram", label: "Instagram", url: "https://www.instagram.com/your-profile" },
      { type: "behance", label: "Behance", url: "https://www.behance.net/your-profile" },
    ],
  },
  "template-73": {
    full_name: "Rowan Ellis Hart",
    designation: "Community Lead",
    company_name: "Pana Outbound",
    work_email: "rowan@pana.example",
    phone_country_code: "+1",
    phone_number: "(415) 555-0173",
    website: "pana.example",
    avatar_url: "/card-art/moonlit-lantern-portrait.jpg",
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
        <ContactRow icon={<Mail className="h-4 w-4" style={{ color: iconColor }} />} label={linkDisplayText(form, email)} ink={ink} muted={muted} line={line} />
      ) : null}
      {phone ? (
        <ContactRow icon={<Phone className="h-4 w-4" style={{ color: iconColor }} />} label={linkDisplayText(form, phone)} ink={ink} muted={muted} line={line} />
      ) : null}
      {site ? (
        <ContactRow href={hrefFor(site)} icon={<Globe className="h-4 w-4" style={{ color: iconColor }} />} label={linkDisplayText(form, site, prettyUrl)} ink={ink} muted={muted} line={line} />
      ) : null}
      {address ? (
        <ContactRow href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} icon={<MapPin className="h-4 w-4" style={{ color: iconColor }} />} label={linkDisplayText(form, address)} ink={ink} muted={muted} line={line} />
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
  accent,
  onAccent,
  onSave,
  onConnect,
  requireCardActions,
}: {
  form: TemplateProps["form"];
  accent: string;
  onAccent: string;
  onSave?: () => void;
  onConnect?: () => void;
  requireCardActions?: boolean;
}) {
  const label = saveContactLabel(form, "Save my contact");
  const showConnect = showConnectAction(form, requireCardActions);
  if (showConnect) {
    return (
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onSave}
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
      onClick={onSave}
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

export function Template51({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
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
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat}>
          <span className="truncate text-[15px] font-medium lowercase tracking-tight">{card.company}</span>
        </CompanyLogoMark>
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
      <SaveBar form={form} accent={tone.accent} onAccent={tone.onAccent} onSave={onSaveContact} onConnect={onLeadCapture} requireCardActions={requireCardActions} />
    </article>
  );
}

export function Template52({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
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
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat}>
          <div className="flex min-w-0 items-center gap-2 text-[16px] lowercase">
            <span className="font-serif text-lg italic" style={{ color: rose }}>{(card.company || card.first || "m").slice(0, 1).toLowerCase()}.</span>
            <span className="truncate">{card.company || card.name}</span>
          </div>
        </CompanyLogoMark>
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
          {roleWithCompany(form) ? <p className="mt-2 text-[13px] leading-snug">{roleWithCompany(form)}</p> : null}
          {card.location ? <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>{card.location}</p> : null}
        </div>
      </section>
      {available ? (
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]" style={{ borderColor: mixHex(rose, tone.flat, 0.4), backgroundColor: mixHex(rose, tone.flat, 0.82) }}>
          <i className="block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: rose }} />
          {available}
        </p>
      ) : null}
      {work.length || card.site || showQr ? (
      <section className="mt-4 grid items-center gap-3 border-y py-4" style={{ borderColor: tone.line, gridTemplateColumns: showQr ? "minmax(0,1fr) auto" : "minmax(0,1fr)" }}>
        <div className="min-w-0">
          {fieldCaption(form, "headline", "") ? (
            <p className="text-[10px] uppercase tracking-[0.12em]" style={{ color: tone.muted }}>{fieldCaption(form, "headline", "")}</p>
          ) : null}
          {work.length ? (
            <h2 className="mt-1 font-serif text-[18px] font-medium leading-tight">
              {work.map((line) => (
                <span key={line} className="block">{line}</span>
              ))}
            </h2>
          ) : null}
          {card.site ? (
            <a href={hrefFor(card.site)} className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium no-underline" style={{ color: tone.ink }}>
              {fieldCaption(form, "website", card.site)}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
        {showQr ? <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.muted} size={72} /> : null}
      </section>
      ) : null}
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={tone.ink} />
      <SocialNav form={form} color={tone.ink} />
      <SaveBar form={form} accent={tone.accent} onAccent={tone.onAccent} onSave={onSaveContact} onConnect={onLeadCapture} requireCardActions={requireCardActions} />
    </article>
  );
}

export function Template53({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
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
          <CompanyLogoMark logo={form.company_logo} website={form.website} base="#000000" plate>
            <span className="truncate text-[15px] lowercase">{card.company || "atelier"}</span>
          </CompanyLogoMark>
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
        <SaveBar form={form} accent={tone.accent} onAccent={tone.onAccent} onSave={onSaveContact} onConnect={onLeadCapture} requireCardActions={requireCardActions} />
      </section>
    </article>
  );
}

export function Template54({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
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
          <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat} plate>
            {card.company ? <p className="truncate text-[15px] lowercase tracking-tight">{card.company}</p> : null}
          </CompanyLogoMark>
          {event[0] ? (
            <p className="mt-3 text-[22px] font-medium leading-tight tracking-tight">
              {event[0]}
              {event[1] ? <span className="mt-0.5 block text-[15px] font-normal" style={{ color: tone.accent }}>{event[1]}</span> : null}
            </p>
          ) : null}
        </div>
      </header>
      <section className="mt-4 flex items-center gap-3">
        <Portrait form={form} ink={tone.ink} className="h-[72px] w-[72px] shrink-0 rounded-2xl" imageClassName="object-[center_18%]" />
        <div className="min-w-0">
          <h1 className="text-[22px] font-medium leading-tight">{card.name}</h1>
          {card.role ? <p className="mt-1 text-[13px]">{card.role}</p> : null}
          {place ? <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>{place}</p> : null}
          {fieldCaption(form, "event", "") ? (
            <span className="mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide" style={{ backgroundColor: tone.accent, color: tone.onAccent }}>
              {fieldCaption(form, "event", "")}
            </span>
          ) : null}
        </div>
      </section>
      {chips.length || note ? (
        <section className="mt-4">
          {fieldCaption(form, "headline", "") ? <p className="text-[13px] font-medium">{fieldCaption(form, "headline", "")}</p> : null}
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
      {showQr ? (
      <section className="mt-4 flex items-center justify-between gap-3 rounded-xl border px-3 py-3" style={{ borderColor: "rgba(255,255,255,0.12)", backgroundColor: "rgba(255,255,255,0.04)" }}>
        <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to save")} muted={tone.muted} size={72} />
      </section>
      ) : null}
      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line="rgba(255,255,255,0.12)" iconColor={tone.accent} />
      <SocialNav form={form} color={tone.ink} />
      <SaveBar form={form} accent={tone.accent} onAccent={tone.onAccent} onSave={onSaveContact} onConnect={onLeadCapture} requireCardActions={requireCardActions} />
    </article>
  );
}

function PanaMark({ className, gap = "#F4ECE3" }: { className?: string; gap?: string }) {
  return (
    <svg viewBox="0 0 64 56" aria-hidden="true" className={className}>
      <g fill="currentColor" stroke={gap} strokeWidth="2.6" strokeLinejoin="round">
        <rect x="5" y="15" width="21" height="33" rx="3.5" transform="rotate(-34 15.5 31.5)" />
        <rect x="15" y="9" width="22" height="36" rx="3.8" transform="rotate(-14 26 27)" />
        <rect x="28" y="4" width="24" height="40" rx="4" transform="rotate(12 40 24)" />
      </g>
    </svg>
  );
}

export function Template55({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#F4ECE3", "#FF5B37");
  const card = useCard(form);
  const lines = bioLines(form.bio?.trim() || "");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const brandTop = "pana";
  const brandBottom = "events";
  const portrait = avatarPhotoSrcForDisplay(form.card_avatar_url || form.avatar_url || "");
  const email = form.work_email?.trim() || "";
  const phone = phoneText(form);
  const site = form.website?.trim() || "";
  const address = form.address?.trim() || "";
  const socials = socialRows(form);
  const paper = tone.flat || "#F4ECE3";

  return (
    <article
      className="flex min-h-[570px] w-[380px] flex-col overflow-hidden rounded-[28px] px-6 pt-5"
      style={{ background: tone.background, color: tone.ink }}
    >
      <header className="flex items-center justify-between gap-3">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat}>
          <div className="flex items-center gap-1.5">
            <PanaMark className="h-8 w-8 shrink-0" gap={paper} />
            <span className="text-[15px] font-extrabold lowercase leading-[0.85] tracking-tight">
              {brandTop}
              {brandBottom ? <span className="block">{brandBottom}</span> : null}
            </span>
          </div>
        </CompanyLogoMark>
      </header>

      <section className="relative mt-5 min-h-[112px]">
        <div className="pointer-events-none absolute -right-1 top-0 h-[114px] w-[110px] rotate-[8deg]">
          <span
            className="absolute inset-[-4px_6px_4px_-6px] -rotate-[15deg] rounded-md border"
            style={{ borderColor: tone.accent }}
          />
          <div className="h-full w-full overflow-hidden rounded-md border-4 bg-[#B8A494]" style={{ borderColor: "#FAFAF6" }}>
            {portrait ? (
              <img
                src={portrait}
                alt=""
                className="h-full w-full scale-105 object-cover object-[center_30%] grayscale"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xl font-medium text-white">
                {initials(card.name)}
              </div>
            )}
          </div>
        </div>
        <h1 className="relative z-[2] max-w-[210px] text-[36px] font-semibold leading-[0.95] tracking-[-0.03em]">
          <span className="block">
            {card.first}
            {card.last ? null : <span style={{ color: tone.accent }}>.</span>}
          </span>
          {card.last ? (
            <span className="mt-0.5 block w-max pr-2" style={{ background: paper }}>
              {card.last}
              <span style={{ color: tone.accent }}>.</span>
            </span>
          ) : null}
        </h1>
      </section>

      {card.role ? <p className="mt-5 text-[13px] font-semibold">{card.role}</p> : null}
      {card.company || card.location ? (
        <p className="mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: tone.muted }}>
          {card.company ? <span>{card.company}</span> : null}
          {card.company && card.location ? (
            <i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: tone.accent }} />
          ) : null}
          {card.location ? <span>{card.location}</span> : null}
        </p>
      ) : null}

      {lines.length || showQr ? (
        <section className="mt-4 flex items-center justify-between gap-3 border-y py-3.5" style={{ borderColor: tone.line }}>
          {lines.length ? (
            <p className="font-serif text-[20px] italic leading-[1.06] tracking-tight">
              {lines.map((line) => (
                <span key={line} className="block">{line}</span>
              ))}
            </p>
          ) : (
            <span />
          )}
          {showQr ? (
            <figure className="m-0 shrink-0 text-center">
              <div className="overflow-hidden rounded-md bg-white">
                <CardQr value={qrValue} form={form} colors={colors} size={92} />
              </div>
              <figcaption className="mt-1 font-mono text-[8px] uppercase tracking-[0.12em]" style={{ color: "#C2381A" }}>
                {fieldCaption(form, "qr", "Scan to connect")}
              </figcaption>
            </figure>
          ) : null}
        </section>
      ) : null}

      <div className="mt-1">
        {email ? (
          <div className="flex cursor-default select-text min-h-8 items-center gap-3 py-1.5 text-[13px]" style={{ color: tone.ink }}>
            <Mail className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, email)}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: tone.muted }} />
          </div>
        ) : null}
        {phone ? (
          <div className="flex cursor-default select-text min-h-8 items-center gap-3 py-1.5 text-[13px]" style={{ color: tone.ink }}>
            <Phone className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, phone)}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: tone.muted }} />
          </div>
        ) : null}
        {site ? (
          <a href={hrefFor(site)} className="flex min-h-8 items-center gap-3 py-1.5 text-[13px] no-underline" style={{ color: tone.ink }}>
            <Globe className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, site, prettyUrl)}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: tone.muted }} />
          </a>
        ) : null}
        {address ? (
          <a href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} className="flex min-h-8 items-center gap-3 py-1.5 text-[13px] no-underline" style={{ color: tone.ink }}>
            <MapPin className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, address)}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: tone.muted }} />
          </a>
        ) : null}
      </div>

      {socials.length ? (
        <nav className="mt-1 flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: tone.line }} aria-label="Social profiles">
          {socials.map((row, index) => {
            const type = String(row.type || "link").toLowerCase();
            const url = (row.url || "").trim();
            return (
              <a
                key={`${type}-${index}`}
                href={url ? hrefFor(url) : undefined}
                className="inline-flex min-h-7 items-center gap-1 text-[11px] no-underline"
                style={{ color: tone.ink }}
              >
                {linkLabel(type, row.label)}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            );
          })}
        </nav>
      ) : null}

      <footer className="-mx-6 mt-auto px-6 pb-4 pt-4" style={{ background: tone.ink, color: paper }}>
        <div className="flex flex-col gap-3">
          {showConnectAction(form, requireCardActions) ? (
            <button
              type="button"
              onClick={onLeadCapture}
              className="flex h-10 w-full items-center justify-center rounded-md text-sm font-medium"
              style={{ background: tone.accent, color: tone.ink }}
            >
              {connectButtonLabel(form)}
            </button>
          ) : null}
          <button type="button" onClick={onSaveContact} className="flex w-full items-center justify-between text-left">
            <span>
              <strong className="block text-[15px] font-medium tracking-tight">
                {saveContactLabel(form, "Save my contact")}
              </strong>
              <small className="mt-1 block text-[11px]" style={{ color: "#BFB6AB" }}>
                {card.first && card.first !== "Your" ? `Save ${card.first} to your contacts` : "Save to your contacts"}
              </small>
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-md" style={{ background: tone.accent, color: tone.ink }}>
              <Download className="h-4 w-4" />
            </span>
          </button>
        </div>
      </footer>
    </article>
  );
}

export function Template56({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#F2FCF7", "#B82162");
  const card = useCard(form);
  const lines = bioLines(form.bio?.trim() || "");
  const headline = lines[0] || "";
  const detail = lines.slice(1).join(" ");
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article className="w-[380px] overflow-hidden rounded-[28px] px-5 pb-5 pt-4" style={{ background: tone.background, color: tone.ink }}>
      <header className="flex items-center justify-between gap-3">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat}>
          <span className="truncate text-[16px] lowercase tracking-tight">{card.company || "relay"}</span>
        </CompanyLogoMark>
      </header>
      <section className="mt-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[34px] font-medium leading-[0.92] tracking-tight">
            {card.first}
            {card.last ? <span className="block">{card.last}</span> : null}
          </h1>
          {roleWithCompany(form) ? <p className="mt-2 text-[13px]" style={{ color: tone.muted }}>{roleWithCompany(form)}</p> : null}
          {card.location ? <p className="mt-1 text-[12px]" style={{ color: tone.muted }}>{card.location}</p> : null}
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
      <SaveBar form={form} accent={tone.accent} onAccent={tone.onAccent} onSave={onSaveContact} onConnect={onLeadCapture} requireCardActions={requireCardActions} />
    </article>
  );
}

function SolanaSun({ className, color }: { className?: string; color: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className} style={{ color }}>
      <circle cx="16" cy="16" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M16 2v4m0 20v4M2 16h4m20 0h4M6 6l3 3m14 14 3 3M6 26l3-3M23 9l3-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Template57({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#FFFDF8", "#B95135");
  const card = useCard(form);
  const eyebrow = form.card_title?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  const socials = socialRows(form);
  const email = form.work_email?.trim() || "";
  const phone = phoneText(form);
  const site = form.website?.trim() || "";
  const address = form.address?.trim() || "";

  return (
    <article
      className="flex min-h-[570px] w-[380px] flex-col overflow-hidden rounded-[28px] px-6 pb-5 pt-5"
      style={{ background: tone.background, color: tone.ink }}
    >
      <header className="flex h-8 items-center">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat}>
          <span className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold tracking-tight">
            <SolanaSun className="h-6 w-6 shrink-0" color={tone.accent} />
            {card.company ? <span className="truncate lowercase">{card.company}</span> : null}
          </span>
        </CompanyLogoMark>
      </header>

      <section
        className="mt-5 grid gap-2"
        style={{ gridTemplateColumns: showQr ? "1.15fr 1fr" : "1fr" }}
      >
        <Portrait
          form={form}
          ink={tone.ink}
          className="h-[160px] w-full rounded-md"
          imageClassName="object-[center_40%]"
        />
        {showQr ? (
          <div
            className="flex h-[160px] flex-col items-center justify-center gap-2 rounded-md px-2"
            style={{ background: mixHex(tone.accent, tone.flat, 0.82) }}
          >
            {fieldCaption(form, "qr", "") ? (
            <p className="font-mono text-[9px] uppercase tracking-[0.12em]" style={{ color: tone.accent }}>
              {fieldCaption(form, "qr", "")}
            </p>
            ) : null}
            <QrBlock
              qrValue={qrValue}
              form={form}
              colors={colors}
              caption={fieldCaption(form, "qr", "Scan to save")}
              muted={tone.muted}
              size={88}
            />
          </div>
        ) : null}
      </section>

      <section className="mt-4">
        {eyebrow ? (
          <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: tone.accent }}>
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-[30px] font-medium leading-none tracking-tight">{card.name}</h1>
        {card.role ? <p className="mt-2 text-[13px] font-medium">{card.role}</p> : null}
        {card.company || card.location ? (
          <p className="mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: tone.muted }}>
            {card.company ? <span>{card.company}</span> : null}
            {card.company && card.location ? <span style={{ color: tone.accent }}>·</span> : null}
            {card.location ? <span>{card.location}</span> : null}
          </p>
        ) : null}
      </section>

      {email || phone || site || address ? (
        <div className="mt-4 border-t" style={{ borderColor: tone.line }}>
          {email ? (
            <div className="flex cursor-default select-text min-h-9 items-center gap-3 border-b py-2 text-[13px]" style={{ color: tone.ink, borderColor: tone.line }}>
              <Mail className="h-4 w-4 shrink-0" style={{ color: tone.accent }} />
              <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, email)}</span>
              <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: tone.muted }} />
            </div>
          ) : null}
          {phone ? (
            <div className="flex cursor-default select-text min-h-9 items-center gap-3 border-b py-2 text-[13px]" style={{ color: tone.ink, borderColor: tone.line }}>
              <Phone className="h-4 w-4 shrink-0" style={{ color: tone.accent }} />
              <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, phone)}</span>
              <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: tone.muted }} />
            </div>
          ) : null}
          {site ? (
            <a href={hrefFor(site)} className="flex min-h-9 items-center gap-3 border-b py-2 text-[13px] no-underline" style={{ color: tone.ink, borderColor: tone.line }}>
              <Globe className="h-4 w-4 shrink-0" style={{ color: tone.accent }} />
              <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, site, prettyUrl)}</span>
              <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: tone.muted }} />
            </a>
          ) : null}
          {address ? (
            <a href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} className="flex min-h-9 items-center gap-3 border-b py-2 text-[13px] no-underline" style={{ color: tone.ink, borderColor: tone.line }}>
              <MapPin className="h-4 w-4 shrink-0" style={{ color: tone.accent }} />
              <span className="min-w-0 flex-1 truncate">{linkDisplayText(form, address)}</span>
              <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: tone.muted }} />
            </a>
          ) : null}
        </div>
      ) : null}

      {socials.length ? (
        <nav className="mt-3 flex items-center justify-between gap-2" aria-label="Social profiles">
          {socials.map((row, index) => {
            const type = String(row.type || "link").toLowerCase();
            const url = (row.url || "").trim();
            return (
              <a
                key={`${type}-${index}`}
                href={url ? hrefFor(url) : undefined}
                className="inline-flex items-center gap-1 text-[11px] no-underline"
                style={{ color: tone.ink }}
              >
                {linkLabel(type, row.label)}
                <ArrowUpRight className="h-3 w-3" style={{ color: tone.accent }} />
              </a>
            );
          })}
        </nav>
      ) : null}

      <div className="mt-auto pt-4">
        <SaveBar
          form={form}
          accent={tone.accent}
          onAccent={tone.onAccent}
          onSave={onSaveContact}
          onConnect={onLeadCapture}
          requireCardActions={requireCardActions}
        />
      </div>
    </article>
  );
}

function MoonMark({ className, color }: { className?: string; color: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z" />
    </svg>
  );
}

function CapMark({ className, color }: { className?: string; color: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3 9 9-5 9 5-9 5-9-5Zm3 3v6c4 3 8 3 12 0v-6M21 9v8" />
    </svg>
  );
}

/** Afterhours: a midnight invitation with a portrait moon and a connection ticket. */
export function Template70({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#191424", "#FFA052");
  const card = useCard(form);
  const lilac = mixHex("#C8AFE8", tone.flat, 0.15);
  const panel = mixHex(tone.ink, tone.flat, 0.94);
  const panelLine = mixHex(lilac, tone.flat, 0.7);
  const [lead = "Good ideas.", twist = "Wicked company."] = bioLines(form.bio || "");
  const dateline = (form.card_title || "").split("·").map((part) => part.trim()).filter(Boolean);
  const email = form.work_email?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article
      className="relative flex min-h-[570px] w-[380px] flex-col overflow-hidden rounded-[28px] px-6 pb-5 pt-5"
      style={{ background: tone.background, color: tone.ink }}
    >
      <svg
        viewBox="0 0 120 230"
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-[138px] w-[72px] overflow-hidden rounded-tr-[28px]"
        fill="none"
        stroke="#C8AFE8"
        strokeWidth={0.85}
      >
        <g opacity={0.25}>
          <path d="M120 0H0M120 0 9 46M120 0 35 85M120 0 74 111M120 0v120" />
          <path d="M90 0Q94 4 92 12Q96 15 99 21Q105 22 109 28Q114 26 120 30M60 0Q66 10 65 23Q72 30 78 42Q89 47 97 55Q110 52 120 60M30 0Q39 13 37 34Q50 46 56 64Q72 71 86 83Q107 79 120 90M0 0Q14 20 9 46Q25 63 35 85Q58 92 74 111Q103 107 120 120" />
        </g>
        <path d="M88 78v94" strokeWidth={0.65} opacity={0.38} />
        <g stroke="#AA90C2" strokeWidth={1.4} opacity={0.75}>
          <path d="m83 178-7-6-5 3m12 7-10-1-5 5m15 0-10 4-2 6m12-7-6 7 1 6m15-24 7-6 5 3m-12 7 10-1 5 5m-15 0 10 4 2 6m-12-7 6 7-1 6" />
          <ellipse cx="88" cy="186" rx="7" ry="9" fill="#AA90C2" stroke="none" />
          <circle cx="88" cy="176" r="5" fill="#AA90C2" stroke="none" />
          <circle cx="86.3" cy="175.5" r="1" fill="#F7F0FC" stroke="none" />
          <circle cx="89.7" cy="175.5" r="1" fill="#F7F0FC" stroke="none" />
        </g>
      </svg>
      <header className="relative z-[1] flex h-8 items-center">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat}>
          <span className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold leading-tight tracking-tight">
            <MoonMark className="h-6 w-6 shrink-0" color={tone.accent} />
            {card.company ? <span className="truncate lowercase">{card.company}</span> : null}
          </span>
        </CompanyLogoMark>
      </header>

      <section className="mt-4 text-center">
        {dateline.length ? (
          <div className="flex items-center justify-center gap-2 font-mono text-[9px] uppercase tracking-[0.08em]" style={{ color: tone.muted }}>
            <span>{dateline[0]}</span>
            {dateline[1] ? <span className="h-px w-5" style={{ background: panelLine }} aria-hidden="true" /> : null}
            {dateline[1] ? <span>{dateline[1]}</span> : null}
          </div>
        ) : null}
        <h2 className="mt-3 text-[23px] font-medium leading-[1.02] tracking-tight">
          {lead}
          {twist ? (
            <>
              <br />
              <em className="font-serif text-[28px] font-medium" style={{ color: tone.accent }}>{twist}</em>
            </>
          ) : null}
        </h2>

        <div className="relative mt-1 h-[130px] w-full">
          <img src="/card-art/afterhours-ghost.png" alt="" aria-hidden="true" className="pointer-events-none absolute z-[2] h-[80px] w-[80px] -rotate-3 object-contain" style={{ left: "9.7%", top: 38 }} />
          <div
            className="absolute left-1/2 h-[84px] w-[66%] rounded-[50%] border border-dashed"
            style={{ top: 25, borderColor: panelLine, transform: "translateX(-50%) rotate(-12deg)" }}
            aria-hidden="true"
          />
          <span className="absolute font-serif text-[11px] leading-none" style={{ left: 79, top: 26, color: lilac }} aria-hidden="true">✦</span>
          <span className="absolute font-serif text-[8px] leading-none" style={{ right: 64, top: 26, color: lilac }} aria-hidden="true">✦</span>
          <span className="absolute font-serif text-[9px] leading-none" style={{ left: 68, bottom: 30, color: lilac }} aria-hidden="true">+</span>
          <div className="absolute left-1/2 h-[112px] w-[112px] -translate-x-1/2 rounded-full p-[5px]" style={{ top: 11, background: lilac }}>
            <Portrait form={form} ink={tone.ink} className="h-full w-full rounded-full" imageClassName="object-[center_32%]" />
          </div>
          <img src="/card-art/afterhours-pumpkin.png" alt="" aria-hidden="true" className="pointer-events-none absolute z-[2] h-[80px] w-[80px] rotate-[5deg] object-contain" style={{ right: 28, bottom: 2 }} />
        </div>

        <div className="mt-2">
          <h1 className="text-[24px] font-medium leading-none tracking-tight">{card.name}</h1>
          {card.role ? <p className="mt-1.5 text-[13px]">{card.role}</p> : null}
          {card.company || card.location ? (
            <span className="mt-1 block text-[11px]" style={{ color: tone.muted }}>
              {[card.company, card.location].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </div>
      </section>

      <section
        className="relative mt-4 grid items-center gap-3 overflow-hidden rounded-lg border p-3"
        style={{ background: panel, borderColor: panelLine, gridTemplateColumns: showQr ? "minmax(0,1fr) 104px" : "minmax(0,1fr)" }}
      >
        <span className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border" style={{ background: tone.flat, borderColor: panelLine }} aria-hidden="true" />
        <span className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border" style={{ background: tone.flat, borderColor: panelLine }} aria-hidden="true" />
        <div className="min-w-0 pl-1">
          <span className="font-mono text-[8px] uppercase tracking-[0.06em]" style={{ color: tone.muted }}>Admit one good conversation</span>
          <h2 className="mt-1.5 font-serif text-[20px] font-medium leading-[1.02]">
            Let&apos;s make
            <br />
            some magic.
          </h2>
          {email ? (
            <a
              href={`mailto:${email}`}
              className="mt-2.5 inline-flex items-center gap-2 rounded px-2.5 py-1.5 text-[11px] font-medium no-underline"
              style={{ background: tone.accent, color: tone.onAccent }}
            >
              Start a conversation
              <ArrowUpRight className="h-3 w-3" />
            </a>
          ) : null}
        </div>
        {showQr ? (
          <div className="border-l border-dashed pl-3" style={{ borderColor: panelLine }}>
            <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.muted} size={76} />
          </div>
        ) : null}
      </section>

      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={lilac} />
      <SocialNav form={form} color={tone.ink} />
      <div className="mt-auto pt-2">
        <SaveBar
          form={form}
          accent={tone.accent}
          onAccent={tone.onAccent}
          onSave={onSaveContact}
          onConnect={onLeadCapture}
          requireCardActions={requireCardActions}
        />
      </div>
    </article>
  );
}

/** Neon Campus: a sticker-bright student card with a tilted photo and a résumé call-out. */
export function Template71({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#F8F7F0", "#CBF04A");
  const card = useCard(form);
  const teal = (colors?.secondary || "").trim() || "#258891";
  const outline = tone.ink;
  const callout = mixHex("#B8E3E4", tone.flat, 0.1);
  const pill = form.card_title?.trim() || "";
  const site = form.website?.trim() || "";
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article
      className="flex min-h-[570px] w-[380px] flex-col overflow-hidden rounded-[22px] border-[1.5px] px-6 pb-5 pt-5"
      style={{ background: tone.background, color: tone.ink, borderColor: outline, boxShadow: `5px 5px 0 ${outline}20` }}
    >
      <header className="flex h-8 items-center">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={tone.flat}>
          <span className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold leading-tight tracking-tight">
            <CapMark className="h-6 w-6 shrink-0" color={tone.ink} />
            {card.company ? <span className="truncate lowercase">{card.company}</span> : null}
          </span>
        </CompanyLogoMark>
      </header>

      <section className="mt-5 grid items-center gap-2" style={{ gridTemplateColumns: "minmax(0,1fr) 116px" }}>
        <div className="min-w-0">
          {pill ? (
            <span
              className="inline-flex -rotate-3 items-center rounded-full border px-2 py-1 font-mono text-[10px] font-medium uppercase leading-none"
              style={{ background: tone.accent, color: tone.onAccent, borderColor: outline }}
            >
              {pill}
            </span>
          ) : null}
          <h1 className="mt-2 text-[34px] font-bold leading-[0.95] tracking-tight">
            {card.first}
            {card.last ? (
              <>
                <br />
                {card.last}
              </>
            ) : null}
            <span style={{ color: teal }}>!</span>
          </h1>
          {card.role ? <p className="mt-2 text-[12px] leading-snug">{card.role}</p> : null}
          {card.location ? (
            <span className="mt-1.5 block font-mono text-[9px] uppercase" style={{ color: mixHex(teal, tone.ink, 0.5) }}>{card.location}</span>
          ) : null}
        </div>
        <div className="relative rotate-[5deg] rounded-lg border-[1.5px] bg-white p-1" style={{ borderColor: outline, boxShadow: `4px 4px 0 ${tone.accent}` }}>
          <Portrait form={form} ink={tone.ink} className="h-[126px] w-full rounded" />
          <span
            className="absolute -bottom-2 -right-2 -rotate-12 rounded-full border px-1.5 py-2 font-mono text-[11px] leading-none"
            style={{ background: callout, borderColor: outline }}
            aria-hidden="true"
          >
            &lt;/&gt;
          </span>
        </div>
      </section>

      <section
        className="mt-5 flex items-center justify-between gap-3 rounded-lg border-[1.5px] p-3"
        style={{ background: callout, color: inkOn(callout), borderColor: outline, boxShadow: `2px 2px 0 ${outline}` }}
      >
        <div className="min-w-0">
          <span className="font-mono text-[8px] uppercase" style={{ color: mixHex(teal, tone.ink, 0.4) }}>Small intro. Big potential.</span>
          <h2 className="mt-1.5 text-[19px] font-semibold leading-[1.02] tracking-tight">
            Meet your next
            <br />
            team member.
          </h2>
          {site ? (
            <a
              href={hrefFor(site)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-medium text-white no-underline"
              style={{ background: outline }}
            >
              View my work
              <ArrowUpRight className="h-3 w-3" />
            </a>
          ) : null}
        </div>
        {showQr ? (
          <QrBlock qrValue={qrValue} form={form} colors={colors} caption={fieldCaption(form, "qr", "Scan to connect")} muted={tone.muted} size={72} />
        ) : null}
      </section>

      <ContactStack form={form} ink={tone.ink} muted={tone.muted} line={tone.line} iconColor={teal} />
      <SocialNav form={form} color={teal} />
      <div className="mt-auto pt-2">
        <SaveBar
          form={form}
          accent={tone.accent}
          onAccent={tone.onAccent}
          onSave={onSaveContact}
          onConnect={onLeadCapture}
          requireCardActions={requireCardActions}
        />
      </div>
    </article>
  );
}

/** Pana Halloween: a parchment card under a moonlit cover, with a pumpkin on the portrait rim. */
export function Template72({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#EFE1CC", "#E98D32");
  const card = useCard(form);
  const ink = "#161210";
  const muted = "#817163";
  const nameLines = card.name.split(/\s+/).filter(Boolean);
  const role = [card.role, card.company].filter(Boolean).join(" · ");
  const socials = socialRows(form);
  const email = form.work_email?.trim() || "";
  const phone = phoneText(form);
  const site = form.website?.trim() || "";
  const address = form.address?.trim() || "";
  const contacts = [
    email ? { icon: <Mail className="h-[13px] w-[13px]" />, label: linkDisplayText(form, email), href: `mailto:${email}` } : null,
    phone ? { icon: <Phone className="h-[13px] w-[13px]" />, label: linkDisplayText(form, phone), href: phoneHref(form) } : null,
    site ? { icon: <Globe className="h-[13px] w-[13px]" />, label: linkDisplayText(form, site, prettyUrl), href: hrefFor(site) } : null,
    address ? { icon: <MapPin className="h-[13px] w-[13px]" />, label: linkDisplayText(form, address), href: `https://maps.google.com/?q=${encodeURIComponent(address)}` } : null,
  ].filter(Boolean) as { icon: ReactNode; label: string; href: string }[];
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article
      className="relative isolate flex min-h-[669px] w-[380px] flex-col overflow-hidden rounded-[19px] border px-6 pb-4"
      style={{ backgroundColor: "#EFE1CC", borderColor: "#A9917955", color: ink }}
    >
      <img src="/card-art/pana-halloween-parchment.jpg" alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 h-full w-full object-fill" />
      <img src="/card-art/pana-halloween-cover.jpg" alt="" aria-hidden="true" className="pointer-events-none absolute left-0 top-0 -z-10 h-[189px] w-full object-cover" />

      <header className="flex h-[86px] items-start justify-between pt-[17px]">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base="#201A17">
          <span />
        </CompanyLogoMark>
      </header>

      <div className="relative h-[118px] w-[118px] shrink-0 rounded-full border bg-[#FFFAF0] p-1" style={{ borderColor: tone.accent, boxShadow: `0 4px 19px ${tone.accent}20` }}>
        <Portrait form={form} ink={ink} className="h-full w-full rounded-full" imageClassName="object-[center_30%]" />
        <img src="/card-art/pana-halloween-pumpkin.png" alt="" aria-hidden="true" className="pointer-events-none absolute -bottom-[5px] -right-[6px] h-[46px] w-[42px] object-contain drop-shadow-[0_2px_2px_#3D221D33]" />
      </div>

      <section className="mt-5 grid items-start gap-4" style={{ gridTemplateColumns: showQr ? "minmax(0,1fr) 97px" : "minmax(0,1fr)" }}>
        <div className="min-w-0">
          <h1 className="text-[26px] font-semibold leading-[1.04] tracking-tight">
            {nameLines.map((part, index) => (
              <span key={index} className="block">{part}</span>
            ))}
          </h1>
          {role ? <p className="mt-1.5 text-[11px]" style={{ color: muted }}>{role}</p> : null}
        </div>
        {showQr ? (
          <figure className="m-0 text-center">
            <div className="h-[97px] w-[97px] overflow-hidden rounded-[11px] border bg-[#FFFDF7] p-[5px]" style={{ borderColor: tone.accent }}>
              <CardQr value={qrValue} form={form} colors={colors || { background: "#ffffff", primary: "#111111", secondary: "#666666", tertiary: "#ffffff" }} size={85} />
            </div>
            <figcaption className="mt-2 whitespace-nowrap text-[8px] tracking-[0.16em]" style={{ color: "#796B60" }}>
              {fieldCaption(form, "qr", "SCAN TO SAVE")}
            </figcaption>
          </figure>
        ) : null}
      </section>

      {contacts.length ? (
        <section className="mt-5" aria-label="Contact details">
          {contacts.map((row, index) => (
            <a key={index} href={row.href} className="flex min-h-10 items-center gap-[15px] border-b no-underline" style={{ borderColor: "#94816D44", color: ink }}>
              <span className="grid h-[27px] w-[27px] shrink-0 place-items-center rounded-full" style={{ background: "#EAD7BF99", color: tone.accent }}>
                {row.icon}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11px]">{row.label}</span>
              <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: "#857160" }} />
            </a>
          ))}
        </section>
      ) : null}

      {socials.length ? (
        <>
          <p className="mt-4 text-[10px]" style={{ color: "#877566" }}>Explore &amp; connect</p>
          <nav className="mt-2 flex items-center justify-between gap-2" aria-label="Social profiles">
            {socials.map((row, index) => {
              const type = String(row.type || "link").toLowerCase();
              const url = (row.url || "").trim();
              return (
                <a key={`${type}-${index}`} href={url ? hrefFor(url) : undefined} className="inline-flex items-center gap-1 text-[10px] no-underline" style={{ color: ink }}>
                  {linkLabel(type, row.label)}
                  <ArrowUpRight className="h-2.5 w-2.5" style={{ color: "#A16C3F" }} />
                </a>
              );
            })}
          </nav>
        </>
      ) : null}

      <div className="mt-auto pt-4">
        <SaveBar
          form={form}
          accent="#E8AE68"
          onAccent="#2B211A"
          onSave={onSaveContact}
          onConnect={onLeadCapture}
          requireCardActions={requireCardActions}
        />
      </div>
    </article>
  );
}

/** Moonlight: a moonlit sky with a lantern and a peeking ghost over a curved paper panel. */
export function Template73({ form, qrValue, colors, onSaveContact, onLeadCapture, requireCardActions, hideQr, suppressCardQr }: TemplateProps) {
  const tone = palette(colors, "#F5E8D4", "#F0820B");
  const card = useCard(form);
  const ink = "#111310";
  const muted = "#817A6E";
  const role = [card.role, card.company].filter(Boolean).join(" · ");
  const socials = socialRows(form);
  const email = form.work_email?.trim() || "";
  const phone = phoneText(form);
  const site = form.website?.trim() || "";
  const address = form.address?.trim() || "";
  const contacts = [
    email ? { icon: <Mail className="h-[18px] w-[18px]" />, label: linkDisplayText(form, email), href: `mailto:${email}` } : null,
    phone ? { icon: <Phone className="h-[18px] w-[18px]" />, label: linkDisplayText(form, phone), href: phoneHref(form) } : null,
    site ? { icon: <Globe className="h-[18px] w-[18px]" />, label: linkDisplayText(form, site, prettyUrl), href: hrefFor(site) } : null,
    address ? { icon: <MapPin className="h-[18px] w-[18px]" />, label: linkDisplayText(form, address), href: `https://maps.google.com/?q=${encodeURIComponent(address)}` } : null,
  ].filter(Boolean) as { icon: ReactNode; label: string; href: string }[];
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;

  return (
    <article
      className="relative isolate flex min-h-[730px] w-[380px] flex-col overflow-hidden rounded-[19px] px-[25px] pb-4"
      style={{ backgroundColor: "#F5E8D4", color: ink }}
    >
      <img src="/card-art/moonlit-lantern-art.jpg" alt="" aria-hidden="true" className="pointer-events-none absolute left-0 top-0 -z-10 h-[730px] w-full object-cover object-top" />

      <header className="absolute right-[15px] top-4">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base="#111210">
          <span />
        </CompanyLogoMark>
      </header>

      <div className="relative mt-[129px] h-[144px] w-[144px] shrink-0 rounded-full border p-1" style={{ background: "#FFF7E8", borderColor: "#F4BD72", boxShadow: "0 4px 15px #47270E18" }}>
        <Portrait form={form} ink={ink} className="h-full w-full rounded-full" imageClassName="object-[center_30%]" />
        <img src="/card-art/pana-halloween-pumpkin.png" alt="" aria-hidden="true" className="pointer-events-none absolute -bottom-[5px] -right-[6px] h-[46px] w-[42px] object-contain drop-shadow-[0_2px_2px_#3D221D22]" />
      </div>

      <section className="mt-[18px] flex items-start justify-between gap-3 pr-[6px]">
        <div className="min-w-0">
          <h1 className="text-[31px] font-semibold leading-[1.035] tracking-[-1.3px]">
            <span className="block">{card.first}</span>
            {card.last ? <span className="block">{card.last}</span> : null}
          </h1>
          {role ? <p className="mt-[7px] text-[14px]" style={{ color: muted }}>{role}</p> : null}
        </div>
        {showQr ? (
          <figure className="m-0 mt-[2px] w-[118px] shrink-0 text-center">
            <div className="h-[118px] w-[118px] overflow-hidden rounded-[12.5px] border bg-[#FFFDF9] p-1.5" style={{ borderColor: "#F3A747" }}>
              <CardQr value={qrValue} form={form} colors={colors || { background: "#ffffff", primary: "#111111", secondary: "#666666", tertiary: "#ffffff" }} size={104} />
            </div>
            <figcaption className="mt-[7px] whitespace-nowrap text-[8.7px] tracking-[1.3px]" style={{ color: "#79766D" }}>
              {fieldCaption(form, "qr", "SCAN TO SAVE")}
            </figcaption>
          </figure>
        ) : null}
      </section>

      {contacts.length ? (
        <section className="mt-3" aria-label="Contact details">
          {contacts.map((row, index) => (
            <a key={index} href={row.href} className="flex min-h-[47.5px] items-center gap-[23px] border-b no-underline" style={{ borderColor: "#8E817333", color: ink }}>
              <span className="grid w-[19px] shrink-0 place-items-center" style={{ color: tone.accent }}>{row.icon}</span>
              <span className="min-w-0 flex-1 truncate text-[12.5px]">{row.label}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: muted }} />
            </a>
          ))}
        </section>
      ) : null}

      {socials.length ? (
        <>
          <p className="mt-[15px] text-[11px]" style={{ color: muted }}>Explore &amp; connect</p>
          <nav className="mt-[7px] flex items-center justify-between gap-2" aria-label="Social profiles">
            {socials.map((row, index) => {
              const type = String(row.type || "link").toLowerCase();
              const url = (row.url || "").trim();
              return (
                <a key={`${type}-${index}`} href={url ? hrefFor(url) : undefined} className="inline-flex items-center gap-1 text-[11px] no-underline" style={{ color: ink }}>
                  {linkLabel(type, row.label)}
                  <ArrowUpRight className="h-[11px] w-[11px]" style={{ color: muted }} />
                </a>
              );
            })}
          </nav>
        </>
      ) : null}

      <div className="-mx-[11px] mt-auto pt-4">
        {showConnectAction(form, requireCardActions) ? (
          <SaveBar
            form={form}
            accent="#F8BA63"
            onAccent="#16170F"
            onSave={onSaveContact}
            onConnect={onLeadCapture}
            requireCardActions={requireCardActions}
          />
        ) : (
          <MoonlightSaveButton label={saveContactLabel(form, "Save my contact")} onClick={onSaveContact} />
        )}
      </div>
    </article>
  );
}

function MoonlightSaveButton({ label, onClick }: { label: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[57px] w-full items-center justify-between rounded-[14px] border pl-6 pr-1.5 text-[14px] font-medium"
      style={{ color: "#10120F", borderColor: "#F0BE7C", background: "#FFF0D9", boxShadow: "0 4px 11px #69421D10" }}
    >
      <span className="truncate">{label}</span>
      <span className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-[11px]" style={{ background: "#F8BA63", color: "#16170F" }}>
        <Download className="h-5 w-5" />
      </span>
    </button>
  );
}
