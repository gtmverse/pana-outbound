// Vendored from frontend/components/business-cards/templates/ProfileSetCards.tsx by scripts/sync-card-render.sh — do not edit here.
import { Poppins } from "next/font/google";
import type { ReactNode } from "react";
import {
  AtSign,
  BadgeCheck,
  Calendar,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Mail,
  MapPin,
  Phone,
  Share2,
  UserPlus,
} from "lucide-react";
import type { BusinessCard, TemplateProps } from "../types";
import { DEFAULT_COLORS, buttonLabel, fieldCaption, hasCustomShell, inkOn, mixHex, shellBackground, shellFlat } from "../color-palettes";
import { connectButtonLabel, saveContactLabel, showConnectAction } from "../individualCardActions";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { SocialLinkIcon } from "../SocialLinkIcon";
import CardQr from "./CardQr";
import { CompanyLogoMark, roleWithCompany } from "./CardLogo";
import { cn } from "@/card-render/events/lib/utils";
import { linkText } from "../linkDisplay";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const EXPO = "/card-art/expo-banner.jpg";
const JAMES_COVER = "/card-art/james-gold.jpg";
const VJ_COVER = "/card-art/vj-sidhu.jpg";
const ANIKA_COVER = "/card-art/anika-founder.jpg";
const CHARLOTTE_COVER = "/card-art/charlotte-booth.jpg";
const RACHEL_COVER = "/card-art/rachel-cobalt.jpg";

const SKIP = new Set([
  "department",
  "accreditations",
  "event",
  "event_date",
  "hours",
  "project",
  "caption",
]);

export const PROFILE_SET_PREVIEWS: Record<string, Partial<BusinessCard>> = {
  "template-37": {
    full_name: "Marcus Vance",
    designation: "Enterprise Solutions Director",
    company_name: "CloudPulse Data Systems",
    location: "Silicon Valley / SF Bay Area",
    bio: "Accelerating enterprise real-time observability and cloud telemetry for Fortune 500 engineering teams.",
    card_title: "Enterprise SaaS",
    work_email: "marcus.vance@cloudpulse.io",
    phone_country_code: "+1",
    phone_number: "(415) 890-4420",
    website: "cloudpulse.io/enterprise",
    banner_image_url: EXPO,
    social_links: [
      { type: "department", url: "Cloud Telemetry, AI Tracing, FinOps & Scale" },
      { type: "accreditations", url: "SOC2 Certified" },
      { type: "event", url: "35% Faster Incident Resolution · 99.99% Uptime" },
      { type: "calendly", url: "https://cal.com/cloudpulse/marcus-demo", label: "15 min" },
      { type: "linkedin", url: "https://linkedin.com/in/marcus-vance-cloudpulse" },
    ],
  },
  "template-38": {
    full_name: "James Micheal",
    designation: "Director of Operations",
    company_name: "Vortex AI",
    card_title: "Pana Outbound",
    work_email: "charlotte.jones@quantumsync.com",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "vortex.ai",
    avatar_url: JAMES_COVER,
    social_links: [
      { type: "calendly", url: "https://cal.com", label: "Book Demo" },
      { type: "link", url: "https://example.com/brochure", label: "Brochure" },
      { type: "website", url: "https://vortex.ai", label: "Website" },
      { type: "linkedin", url: "https://linkedin.com", label: "LinkedIn" },
    ],
  },
  "template-39": {
    full_name: "VJ Sidhu",
    designation: "You tuber-Ceo, Vj Sidhu Vlogs",
    location: "Chennai, India",
    bio: "Accelerating enterprise real-time observability and cloud telemetry for Fortune 500 engineering teams.",
    website: "youtube.com",
    avatar_url: VJ_COVER,
    social_links: [
      { type: "youtube", url: "https://youtube.com", label: "View My Channel" },
      { type: "instagram", url: "https://instagram.com", label: "Phone" },
      { type: "whatsapp", url: "https://wa.me/1", label: "WhatsApp" },
      { type: "linkedin", url: "https://linkedin.com", label: "E-Mail" },
      { type: "website", url: "https://example.com", label: "Portfolio" },
      { type: "email", url: "mailto:hello@example.com", label: "E-Mail" },
      { type: "department", url: "Youtube, Instagram, 500K Followers, Influencer marketing" },
    ],
  },
  "template-40": {
    full_name: "VJ Sidhu",
    designation: "You tuber-Ceo, Vj Sidhu Vlogs",
    location: "Chennai, India",
    bio: "Accelerating enterprise real-time observability and cloud telemetry for Fortune 500 engineering teams.",
    website: "youtube.com",
    avatar_url: VJ_COVER,
    social_links: [
      { type: "youtube", url: "https://youtube.com", label: "View My Channel" },
      { type: "instagram", url: "https://instagram.com", label: "Phone" },
      { type: "whatsapp", url: "https://wa.me/1", label: "WhatsApp" },
      { type: "linkedin", url: "https://linkedin.com", label: "E-Mail" },
      { type: "website", url: "https://example.com", label: "Portfolio" },
      { type: "email", url: "mailto:hello@example.com", label: "E-Mail" },
      { type: "department", url: "Youtube, Instagram, 500K Followers, Influencer marketing" },
    ],
  },
  "template-41": {
    full_name: "Anika Patel",
    designation: "Founder & CEO · Veridian Health AI",
    company_name: "Sequoia & a16z",
    bio: "Building autonomous diagnostic intelligence and real-time clinical biomarkers.",
    card_title: "Forbes 30U30",
    work_email: "anika@veridianhealth.ai",
    phone_country_code: "+1",
    phone_number: "(415) 555-8120",
    website: "veridianhealth.ai",
    location: "500 Howard St, San Francisco, CA",
    avatar_url: ANIKA_COVER,
    social_links: [
      { type: "calendly", url: "https://cal.com", label: "Book Meeting" },
      { type: "link", url: "https://example.com/deck", label: "Investor Deck & Roadmaps" },
      { type: "linkedin", url: "https://linkedin.com/in/anika-patel-health", label: "anika-patel-health" },
      { type: "twitter", url: "https://x.com/anika_biotech", label: "@anika_biotech" },
    ],
  },
  "template-42": {
    full_name: "Charlotte Jones",
    designation: "Co- Founder",
    company_name: "QuantumSync Technologies",
    work_email: "charlotte.jones@quantumsync.com",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    avatar_url: CHARLOTTE_COVER,
    social_links: [
      { type: "calendly", url: "https://cal.com" },
      { type: "link", url: "https://example.com/brochure" },
      { type: "website", url: "https://quantumsync.ai" },
      { type: "linkedin", url: "https://linkedin.com" },
    ],
  },
  "template-43": {
    full_name: "Rachel Gillespie",
    designation: "Creative Designer",
    company_name: "Ingoude Company",
    card_title: "Available for work",
    work_email: "rachel.gillespie@ingoude.com",
    phone_number: "+1 415 555 0189",
    phone_country_code: "",
    website: "www.ingoude.com",
    location: "San Francisco, CA, USA",
    avatar_url: RACHEL_COVER,
    social_links: [
      { type: "hours", url: "Mon – Sat, 9:00 AM – 6:00 PM" },
      { type: "whatsapp", url: "https://wa.me/1" },
      { type: "linkedin", url: "https://linkedin.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "facebook", url: "https://facebook.com" },
    ],
  },
  "template-44": {
    full_name: "Rachel Gillespie",
    designation: "Creative Designer",
    company_name: "Ingoude Company",
    card_title: "Available for work",
    work_email: "rachel.gillespie@ingoude.com",
    phone_number: "+1 415 555 0189",
    phone_country_code: "",
    website: "www.ingoude.com",
    location: "San Francisco, CA, USA",
    social_links: [
      { type: "hours", url: "Mon – Sat, 9:00 AM – 6:00 PM" },
      { type: "whatsapp", url: "https://wa.me/1" },
      { type: "linkedin", url: "https://linkedin.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "facebook", url: "https://facebook.com" },
    ],
  },
  "template-45": {
    full_name: "Rachel Gillespie",
    designation: "Creative Designer",
    company_name: "Ingoude Company",
    card_title: "Available for work",
    work_email: "rachel.gillespie@ingoude.com",
    phone_number: "+1 415 555 0189",
    phone_country_code: "",
    website: "www.ingoude.com",
    location: "San Francisco, CA, USA",
    social_links: [
      { type: "hours", url: "Mon – Sat, 9:00 AM – 6:00 PM" },
      { type: "whatsapp", url: "https://wa.me/1" },
      { type: "linkedin", url: "https://linkedin.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "facebook", url: "https://facebook.com" },
    ],
  },
};

function socialValue(form: BusinessCard, type: string) {
  return (
    form.social_links?.find((row) => String(row.type || "").toLowerCase() === type)?.url || ""
  ).trim();
}

function splitTags(value?: string | null) {
  return String(value || "")
    .split(/[,·|/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 6);
}

function phoneLine(form: BusinessCard) {
  const number = (form.phone_number || "").trim();
  if (!number) return "";
  const code = (form.phone_country_code || "").trim();
  if (!code || number.startsWith("+") || number.startsWith(code)) return number;
  return `${code} ${number}`;
}

function siteLabel(value?: string | null) {
  return String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "");
}

function siteHref(value?: string | null) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^(https?:|mailto:|tel:)/i.test(raw)) return raw;
  return `https://${raw}`;
}

function iconSocials(form: BusinessCard) {
  return (form.social_links || []).filter((row) => {
    const type = String(row.type || "").toLowerCase();
    return Boolean(row.url?.trim()) && !SKIP.has(type);
  });
}

/** Email, phone and website as icon rows, unless the socials already include them. */
function contactRows(form: BusinessCard) {
  const have = new Set(iconSocials(form).map((row) => String(row.type || "").toLowerCase()));
  const email = (form.work_email || "").trim();
  const phone = phoneLine(form);
  const site = (form.website || "").trim();
  return [
    email && !have.has("email") ? { type: "email", url: `mailto:${email}`, label: "E-mail" } : null,
    phone && !have.has("phone") ? { type: "phone", url: `tel:${phone.replace(/\s+/g, "")}`, label: "Phone" } : null,
    site && !have.has("website") ? { type: "website", url: site, label: "Website" } : null,
  ].filter((row): row is { type: string; url: string; label: string } => Boolean(row));
}

function photoSrc(form: BusinessCard) {
  return (form.card_avatar_url || form.avatar_url || "").trim();
}

function bannerSrc(form: BusinessCard, fallback = "") {
  return (form.banner_image_url || "").trim() || fallback;
}

function nameParts(name: string) {
  const bits = name.trim().split(/\s+/).filter(Boolean);
  return { first: bits[0] || name, rest: bits.slice(1).join(" ") };
}

function CoverPhoto({ src, name, className }: { src: string; name: string; className?: string }) {
  if (src) return <img src={src} alt="" className={cn("h-full w-full object-cover", className)} />;
  return (
    <div className={cn("flex h-full w-full items-center justify-center bg-[#243044]", className)}>
      <CardTemplateAvatar avatarUrl="" displayName={name} sizePx={72} />
    </div>
  );
}

function Mark({ color }: { color: string }) {
  return (
    <span className="relative h-6 w-6 shrink-0" aria-hidden>
      <span className="absolute left-0 top-1 h-4 w-2 rotate-[-18deg] rounded-full" style={{ background: color }} />
      <span className="absolute right-0 top-1 h-4 w-2 rotate-[-18deg] rounded-full" style={{ background: color }} />
    </span>
  );
}

export function Template37({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
}: TemplateProps) {
  const accent = colors.primary || "#2563eb";
  const shell = shellBackground(colors, "#f8fafc");
  const name = form.full_name?.trim() || "Your name";
  const tags = splitTags(socialValue(form, "department"));
  const cert = socialValue(form, "accreditations");
  const stat = socialValue(form, "event");
  const meeting = form.social_links?.find((row) => row.type === "calendly");
  const linkedin = form.social_links?.find((row) => row.type === "linkedin");
  const showQr = !hideQr && !suppressCardQr && Boolean(qrValue);
  return (
    <div className={cn(poppins.className, "w-[380px] overflow-hidden bg-[#f8fafc] text-[#0f172a]")} style={{ background: shell, color: hasCustomShell(colors, "#f8fafc") ? inkOn(colors.background || colors.waveStart || "#f8fafc") : undefined }}>
      <div className="relative h-[140px] bg-[#020617]">
        <img src={bannerSrc(form, EXPO)} alt="" className="h-full w-full object-cover opacity-90" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#020617]/80 via-[#020617]/30 to-transparent" />
        {form.card_title ? (
          <span className="absolute right-4 top-3 rounded-full border border-white/40 bg-[#1d4ed8]/85 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
            {form.card_title}
          </span>
        ) : null}
      </div>
      <div className="relative px-5 pb-6">
        <div className="-mt-11 flex items-end justify-between">
          <div className="relative h-[84px] w-[84px] rounded-full bg-white p-1 shadow-lg">
            <CoverPhoto src={photoSrc(form)} name={name} className="rounded-full" />
            <span className="absolute bottom-1 right-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#10b981]" />
          </div>
          {form.company_logo || form.company_name ? (
            <CompanyLogoMark logo={form.company_logo} website={form.website} base="#020617">
              <span className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-[#dbeafe] bg-[#eff6ff] px-2.5 py-1 text-[11px] font-bold text-[#1e40af]">
                <span className="h-2 w-2 rounded-full" style={{ background: accent }} />
                {form.company_name?.split(" ")[0] || "Company"}
              </span>
            </CompanyLogoMark>
          ) : null}
        </div>
        <div className="mt-3 flex items-center gap-1.5">
          <h1 className="text-[22px] font-extrabold tracking-tight">{name}</h1>
          <BadgeCheck className="h-5 w-5" style={{ color: accent }} />
        </div>
        <p className="text-sm font-semibold" style={{ color: accent }}>{form.designation}</p>
        <p className="text-xs text-[#64748b]">
          {[form.company_name, form.location].filter(Boolean).join(" · ")}
        </p>
        {form.bio ? <p className="mt-3 text-[13px] leading-5 text-[#475569]">{form.bio}</p> : null}
        {tags.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {tags.map((tag) => (
              <span key={tag} className="rounded-full border border-[#e2e8f0] bg-white px-2.5 py-1 text-[11px] text-[#334155]">
                {tag}
              </span>
            ))}
            {cert ? (
              <span className="rounded-full border border-[#bbf7d0] bg-[#f0fdf4] px-2.5 py-1 text-[11px] font-semibold text-[#15803d]">
                {cert}
              </span>
            ) : null}
          </div>
        ) : null}
        <button type="button" onClick={onLeadCapture} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold text-white" style={{ background: accent }}>
          {buttonLabel(form, "Book a Demo")} <ChevronRight className="h-4 w-4" />
        </button>
        {stat ? <p className="mt-2 text-center text-[11px] text-[#64748b]">{stat}</p> : null}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { icon: <Phone className="h-4 w-4" />, label: fieldCaption(form, "phone", "Call Direct"), href: "" },
            { icon: <Mail className="h-4 w-4" />, label: fieldCaption(form, "email", "Email Me"), href: "" },
            { icon: <Share2 className="h-4 w-4" />, label: fieldCaption(form, "website", "Share Card"), href: siteHref(form.website) },
          ].map((item) => (
            item.href ? (
              <a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-1 rounded-2xl border border-[#e2e8f0] bg-white py-3 text-[11px] font-medium">
                <span style={{ color: accent }}>{item.icon}</span>
                {item.label}
              </a>
            ) : (
              <div key={item.label} className="flex cursor-default select-text flex-col items-center gap-1 rounded-2xl border border-[#e2e8f0] bg-white py-3 text-[11px] font-medium">
                <span style={{ color: accent }}>{item.icon}</span>
                {item.label}
              </div>
            )
          ))}
        </div>
        <p className="mb-2 mt-5 text-[10px] font-bold tracking-[0.16em] text-[#94a3b8]">{fieldCaption(form, "company_name", "VERIFIED CHANNELS")}</p>
        <div className="space-y-2">
          {phoneLine(form) ? (
            <div className="flex cursor-default select-text items-center justify-between rounded-2xl border border-[#e2e8f0] bg-white px-3 py-2.5">
              <span className="flex items-center gap-2 text-sm"><Phone className="h-4 w-4" style={{ color: accent }} /><span><span className="block text-[10px] uppercase text-[#94a3b8]">{fieldCaption(form, "phone", "Direct mobile")}</span>{linkText(form, phoneLine(form))}</span></span>
              <span className="text-xs font-semibold" style={{ color: accent }}>Call</span>
            </div>
          ) : null}
          {form.work_email ? (
            <div className="flex cursor-default select-text items-center justify-between rounded-2xl border border-[#e2e8f0] bg-white px-3 py-2.5">
              <span className="flex items-center gap-2 text-sm"><Mail className="h-4 w-4" style={{ color: accent }} /><span><span className="block text-[10px] uppercase text-[#94a3b8]">{fieldCaption(form, "email", "Enterprise email")}</span>{linkText(form, form.work_email)}</span></span>
              <span className="text-xs font-semibold" style={{ color: accent }}>Write</span>
            </div>
          ) : null}
          {meeting?.url ? (
            <a href={siteHref(meeting.url)} className="flex items-center justify-between rounded-2xl border px-3 py-2.5" style={{ borderColor: accent, background: "#eff6ff" }}>
              <span className="flex items-center gap-2 text-sm"><Calendar className="h-4 w-4" style={{ color: accent }} /><span><span className="block text-[10px] uppercase" style={{ color: accent }}>{meeting.label || "Cal.com discovery"}</span>{linkText(form, meeting.url, siteLabel)}</span></span>
              <span className="text-xs font-semibold" style={{ color: accent }}>{meeting.label || "Book"}</span>
            </a>
          ) : null}
          {form.website ? (
            <a href={siteHref(form.website)} className="flex items-center justify-between rounded-2xl border border-[#e2e8f0] bg-white px-3 py-2.5 text-sm">
              <span className="flex items-center gap-2"><Globe className="h-4 w-4" style={{ color: accent }} /><span><span className="block text-[10px] uppercase text-[#94a3b8]">{fieldCaption(form, "website", "Enterprise portal")}</span>{linkText(form, form.website, siteLabel)}</span></span>
              <ChevronRight className="h-4 w-4 text-[#94a3b8]" />
            </a>
          ) : null}
          {linkedin?.url ? (
            <a href={siteHref(linkedin.url)} className="flex items-center justify-between rounded-2xl border border-[#e2e8f0] bg-white px-3 py-2.5 text-sm">
              <span className="flex items-center gap-2"><SocialLinkIcon type="linkedin" className="h-4 w-4" /><span><span className="block text-[10px] uppercase text-[#94a3b8]">Professional network</span>{linkText(form, linkedin.url, siteLabel)}</span></span>
              <span className="text-xs font-semibold" style={{ color: accent }}>Connect</span>
            </a>
          ) : null}
        </div>
        <button type="button" onClick={onSaveContact} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0f172a] text-sm font-semibold text-white">
          <Download className="h-4 w-4" /> Save Contact (.vcf)
        </button>
        {showQr ? (
          <div className="mt-4 rounded-2xl border border-[#e2e8f0] bg-white px-4 py-5 text-center">
            <p className="text-[11px] font-bold tracking-[0.14em]" style={{ color: accent }}>{fieldCaption(form, "headline", "SCAN TO SHARE THIS CARD")}</p>
            <div className="mt-3 flex justify-center"><CardQr value={qrValue} form={form} colors={colors} size={140} /></div>
            <p className="mt-2 text-xs text-[#64748b]">Point phone camera to save {name} to contacts</p>
          </div>
        ) : null}
        {form.company_name ? <p className="mt-4 text-center text-[11px] text-[#94a3b8]">Powered by {form.company_name}</p> : null}
      </div>
    </div>
  );
}

const GOLD_ACTIONS = [
  { type: "calendly", label: "Book Demo" },
  { type: "link", label: "Brochure" },
  { type: "website", label: "Website" },
  { type: "linkedin", label: "LinkedIn" },
] as const;

export function Template38({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onLeadCapture,
  hideQr,
  suppressCardQr,
}: TemplateProps) {
  const custom = hasCustomShell(colors, "#111111");
  const shell = shellBackground(colors, "#111111");
  const flat = shellFlat(colors, "#111111");
  const ink = custom ? inkOn(flat) : "#eeeeee";
  const muted = custom ? mixHex(ink, flat, 0.38) : "#b4b4b4";
  const primary = (colors.primary || "#fac607").trim();
  const themed = primary.toLowerCase() !== "#fac607";
  const gold = themed ? primary : custom ? flat : "#fac607";
  const tile = custom || themed ? mixHex(gold, ink === "#eeeeee" || ink === "#ffffff" ? "#000000" : "#ffffff", 0.62) : "#5c5c5c";
  const rowBg = custom || themed ? mixHex(gold, ink === "#eeeeee" || ink === "#ffffff" ? "#000000" : "#ffffff", 0.72) : "#444444";
  const name = form.full_name?.trim() || "Your name";
  const parts = nameParts(name);
  const photo = photoSrc(form);
  const phone = phoneLine(form);
  const links = iconSocials(form);
  return (
    <div
      className={cn(poppins.className, "relative w-[380px] overflow-hidden rounded-2xl bg-[#0c0c0c] px-4 pb-6 pt-7")}
      style={custom ? { background: shell, color: ink } : { color: ink }}
    >
      <div className="pointer-events-none absolute -right-28 -top-24 size-[420px] rounded-full border-[34px] opacity-80" style={{ borderColor: mixHex(gold, "#000000", 0.25) }} />
      <div className="pointer-events-none absolute -right-8 -top-6 size-[280px] rounded-full border-[26px]" style={{ borderColor: gold }} />
      <div className="pointer-events-none absolute right-8 top-16 size-[150px] rounded-full border-[18px] opacity-80" style={{ borderColor: mixHex(gold, "#ffffff", 0.28) }} />
      <div className="pointer-events-none absolute -bottom-20 -right-10 size-48 rounded-full opacity-90" style={{ background: gold }} />
      <CompanyLogoMark logo={form.company_logo} website={form.website} base={custom ? flat : "#0c0c0c"} className="relative" />
      <div className="relative mt-2 h-[300px]">
        {photo ? <img src={photo} alt="" className="absolute -right-2 top-0 h-[320px] w-[230px] object-cover object-[center_18%]" /> : null}
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-b from-transparent to-[#0c0c0c]" style={custom ? { background: `linear-gradient(180deg, transparent, ${flat})` } : undefined} />
        <div className="absolute bottom-2 left-0">
          <p className="text-[32px] font-semibold leading-none">{parts.first}</p>
          {parts.rest ? <p className="text-[32px] font-semibold leading-none" style={{ color: gold }}>{parts.rest}</p> : null}
        </div>
      </div>
      <div className="relative">
        {form.designation ? <p className="text-lg" style={{ color: muted }}>{form.designation}</p> : null}
        {form.company_name ? <p className="text-[13px] font-semibold" style={{ color: muted }}>{form.company_name}</p> : null}
      </div>
      {links.length ? (
      <div className="relative mt-5 grid grid-cols-4 gap-3">
        {links.slice(0, 4).map((row) => {
          const type = row.type.toLowerCase();
          const item = GOLD_ACTIONS.find((entry) => entry.type === type);
          return (
            <a key={`${type}-${row.url}`} href={siteHref(row.url)}>
            <span className="flex h-[86px] flex-col items-center justify-end gap-2 rounded-lg p-2 text-xs" style={{ background: tile, color: muted }}>
              <span className="text-white" style={{ color: ink }}>
                {type === "calendly" ? <Calendar className="size-7" /> : type === "link" ? <FileText className="size-7" /> : type === "website" ? <Globe className="size-7" /> : <SocialLinkIcon type={type} className="size-7" />}
              </span>
              {row.label || item?.label || type}
            </span>
            </a>
          );
        })}
      </div>
      ) : null}
      <button type="button" onClick={onLeadCapture} className="relative mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-medium" style={{ background: gold, color: inkOn(gold) }}>
        <Calendar className="size-5" />
        {buttonLabel(form, "Book A meeting")}
        <ChevronRight className="size-4" />
      </button>
      <div className="relative mt-4 space-y-3">
        {form.work_email ? (
          <div className="flex h-12 cursor-default select-text items-center justify-between rounded-lg px-4 text-sm" style={{ background: rowBg, color: muted }}>
            <span className="flex min-w-0 items-center gap-3"><AtSign className="size-5 shrink-0" style={{ color: gold }} /><span className="truncate">{linkText(form, form.work_email)}</span></span>
            <ChevronRight className="size-5 shrink-0" />
          </div>
        ) : null}
        {phone ? (
          <div className="flex h-12 cursor-default select-text items-center justify-between rounded-lg px-4 text-sm" style={{ background: rowBg, color: muted }}>
            <span className="flex items-center gap-3"><Phone className="size-5" style={{ color: gold }} />{linkText(form, phone)}</span>
            <ChevronRight className="size-5" />
          </div>
        ) : null}
      </div>
      {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
        <div className="relative mt-5 flex justify-center">
          <div className="rounded-lg bg-white p-2">
            <CardQr value={qrValue} form={form} colors={colors} size={96} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

const LILAC_BLOBS = [
  { className: "-right-[92px] top-[18px] h-[300px] w-[300px]", color: "#b7cbff" },
  { className: "-right-[28px] -top-[78px] h-[220px] w-[220px]", color: "#c9b0ff" },
  { className: "right-[8px] -top-[36px] h-[128px] w-[128px]", color: "#e4bfff" },
  { className: "right-[52px] top-[8px] h-[78px] w-[78px]", color: "#ffffff" },
];

export function Template39({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const designedBg = "#f4f0ff";
  const designedPrimary = "#8460ff";
  const custom = hasCustomShell(colors, designedBg);
  const flat = shellFlat(colors, designedBg);
  const primary = (colors.primary || designedPrimary).trim();
  const themed = primary.toLowerCase() !== designedPrimary;
  const accent = themed ? primary : custom ? flat : designedPrimary;
  const designed = !themed && !custom;
  const pattern = custom ? flat : themed ? primary : "";
  const page = custom
    ? shellBackground(colors, designedBg)
    : "linear-gradient(165deg, #e6edff 0%, #efe7ff 46%, #f6f1ff 100%)";
  const well = designed ? "#f0ecff" : mixHex(accent, "#ffffff", 0.84);
  const tagBg = designed ? "#e6dffe" : mixHex(accent, "#ffffff", 0.8);
  const tagInk = designed ? "#19006f" : mixHex(accent, "#120024", 0.32);
  const buttonInk = inkOn(accent);
  const nameInk = "#201b16";
  const muted = "#6d645b";
  const name = form.full_name?.trim() || "Your name";
  const tags = splitTags(socialValue(form, "department"));
  const channel = form.social_links?.find((row) => row.type === "youtube") || iconSocials(form)[0];
  const circles = [...contactRows(form), ...iconSocials(form).filter((row) => row.type !== "youtube")].slice(0, 5);
  const blobs = pattern
    ? [
        { className: LILAC_BLOBS[0].className, color: mixHex(pattern, "#ffffff", 0.42) },
        { className: LILAC_BLOBS[1].className, color: mixHex(pattern, "#ffffff", 0.18) },
        { className: LILAC_BLOBS[2].className, color: pattern },
        { className: LILAC_BLOBS[3].className, color: mixHex(pattern, "#ffffff", 0.72) },
      ]
    : LILAC_BLOBS;
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden")} style={{ background: page }}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[280px]">
        {blobs.map((blob) => (
          <div
            key={blob.className}
            className={cn("absolute rounded-full", blob.className)}
            style={{ background: `radial-gradient(circle, ${blob.color} 0%, ${blob.color} 46%, transparent 72%)` }}
          />
        ))}
      </div>
      <div className="relative h-[214px] px-4 pt-4">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={custom ? flat : designedBg} />
      </div>
      <div className="relative rounded-t-[24px] bg-[#fdfcff] px-4 pb-6 pt-[92px] text-[#201b16]">
        <div className="text-center">
          <p className="text-2xl font-semibold leading-6" style={{ color: nameInk }}>{name}</p>
          {roleWithCompany(form) ? <p className="mx-auto mt-2 max-w-[250px] text-base leading-[18px]" style={{ color: muted }}>{roleWithCompany(form)}</p> : null}
          {form.location ? (
            <p className="mt-2 flex items-center justify-center gap-1 text-[13px] font-semibold" style={{ color: muted }}>
              <MapPin className="h-4 w-4" /> {form.location}
            </p>
          ) : null}
        </div>
        <div className="mt-7 grid grid-cols-2 gap-3">
          <a href={channel ? siteHref(channel.url) : undefined} className="flex h-12 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium" style={{ backgroundColor: accent, color: buttonInk }}>
            <SocialLinkIcon type={channel?.type || "youtube"} className="h-5 w-5 shrink-0" />
            <span className="truncate">{channel?.label || buttonLabel(form, "View My Channel")}</span>
          </a>
          <button type="button" onClick={onSaveContact} className="flex h-12 items-center justify-center gap-2 rounded-lg border bg-white px-2 text-sm font-medium" style={{ borderColor: accent, color: accent }}>
            <UserPlus className="h-5 w-5 shrink-0" /> {saveContactLabel(form, "Save Contact")}
          </button>
        </div>
        {circles.length ? (
          <div className="mt-7 flex justify-between">
            {circles.map((row) => (
              <a key={row.type + row.label} href={siteHref(row.url)} className="flex max-w-[72px] flex-col items-center gap-3 text-[13px] text-black">
                <span className="flex h-14 w-14 items-center justify-center rounded-full" style={{ background: well, color: accent }}>
                  {row.type === "email" ? <Mail className="h-5 w-5" /> : <SocialLinkIcon type={row.type} className="h-5 w-5" />}
                </span>
                <span className="max-w-full truncate text-center">{row.label || row.type}</span>
              </a>
            ))}
          </div>
        ) : null}
        {form.bio ? (
          <div className="mt-7 rounded-xl border border-[#e2e8f0]/70 bg-white px-4 py-3 shadow-[0_1px_1px_rgba(0,0,0,0.05)]">
            <p className="text-lg font-semibold leading-5 text-[#475569]">{fieldCaption(form, "headline", "About Me")}</p>
            <p className="mt-3 text-[12.5px] leading-5 text-[#475569]">{form.bio}</p>
          </div>
        ) : null}
        {tags.length ? (
          <div className="mt-7 flex gap-3.5 overflow-hidden">
            {tags.map((tag) => (
              <span key={tag} className="shrink-0 rounded-full px-6 py-1.5 text-[10px] leading-4" style={{ background: tagBg, color: tagInk }}>
                {tag}
              </span>
            ))}
          </div>
        ) : null}
        {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
          <div className="mt-7 flex justify-center">
            <CardQr value={qrValue} form={form} colors={colors} size={96} />
          </div>
        ) : null}
        {showConnectAction(form, requireCardActions, true) ? (
        <button type="button" onClick={onLeadCapture} className="mt-7 flex h-12 w-full items-center justify-center rounded-full border bg-transparent text-sm font-medium" style={{ borderColor: accent, color: accent }}>
          {connectButtonLabel(form, "Book A Meet")}
        </button>
        ) : null}
      </div>
      <div className="pointer-events-none absolute left-1/2 top-[92px] z-10 w-[156px] -translate-x-1/2">
        <div className="h-[188px] overflow-hidden rounded-[14px] border-[5px] border-[#fbfaf8] bg-[#cfc8c2]">
          <CoverPhoto src={photoSrc(form) || bannerSrc(form)} name={name} className="object-[center_22%]" />
        </div>
      </div>
    </div>
  );
}

export function Template40({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const designedBg = "#f6f1e8";
  const designedPrimary = "#111111";
  const custom = hasCustomShell(colors, designedBg);
  const flat = shellFlat(colors, designedBg);
  const primary = (colors.primary || designedPrimary).trim();
  const themed = primary.toLowerCase() !== designedPrimary;
  const designed = !themed && !custom;
  const accent = themed ? primary : custom ? flat : designedPrimary;
  const page = custom ? shellBackground(colors, designedBg) : designedBg;
  const sheet = custom
    ? mixHex(flat, "#ffffff", 0.62)
    : themed
      ? mixHex(primary, "#ffffff", 0.78)
      : "#fbfaf8";
  const ink = designed ? "#201b16" : inkOn(sheet);
  const muted = designed ? "#6d645b" : mixHex(ink, sheet, 0.42);
  const well = designed ? "#deded7" : mixHex(accent, "#ffffff", 0.78);
  const tagBg = designed ? "#deded7" : mixHex(accent, "#ffffff", 0.72);
  const tagInk = designed ? "#272c32" : mixHex(accent, "#17120f", 0.35);
  const buttonInk = inkOn(accent);
  const saveInk = designed ? "#252525" : accent;
  const name = form.full_name?.trim() || "Your name";
  const tags = splitTags(socialValue(form, "department"));
  const channel = form.social_links?.find((row) => row.type === "youtube") || iconSocials(form)[0];
  const circles = [...contactRows(form), ...iconSocials(form).filter((row) => row.type !== "youtube")].slice(0, 5);
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden")} style={{ background: page }}>
      <div className="h-[271px] px-4 pt-4">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={flat} />
      </div>
      <svg viewBox="0 0 430 126.688" preserveAspectRatio="none" className="block h-[112px] w-full" aria-hidden>
        <path d="M0 50.1633C8.81012 23.2354 51.4374 -22.0112 151.466 12.425C251.494 46.8612 378.834 19.6974 430 1.81102V124.413L0 126.688V50.1633Z" fill={sheet} />
      </svg>
      <div className="relative -mt-2 px-4 pb-6" style={{ background: sheet, color: ink }}>
        <p className="text-2xl font-semibold leading-6">{name}</p>
        {roleWithCompany(form) ? <p className="mt-2 max-w-[250px] text-base leading-[18px]" style={{ color: muted }}>{roleWithCompany(form)}</p> : null}
        {form.location ? (
          <p className="mt-2 flex items-center gap-1 text-[13px] font-semibold" style={{ color: muted }}>
            <MapPin className="h-4 w-4" /> {form.location}
          </p>
        ) : null}
        <div className="mt-8 grid grid-cols-2 gap-3">
          <a href={channel ? siteHref(channel.url) : undefined} className="flex h-12 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium" style={{ backgroundColor: accent, color: buttonInk }}>
            <SocialLinkIcon type={channel?.type || "youtube"} className="h-5 w-5 shrink-0" />
            <span className="truncate">{channel?.label || buttonLabel(form, "View My Channel")}</span>
          </a>
          <button type="button" onClick={onSaveContact} className="flex h-12 items-center justify-center gap-2 rounded-lg border px-2 text-sm font-medium" style={{ borderColor: accent, color: saveInk, backgroundColor: designed ? "#fffdf6" : mixHex(sheet, "#ffffff", 0.45) }}>
            <UserPlus className="h-5 w-5 shrink-0" /> {saveContactLabel(form, "Save Contact")}
          </button>
        </div>
        {circles.length ? (
          <div className="mt-8 flex justify-between">
            {circles.map((row) => (
              <a key={row.type + row.label} href={siteHref(row.url)} className="flex max-w-[72px] flex-col items-center gap-3 text-[13px]" style={{ color: ink }}>
                <span className="flex h-14 w-14 items-center justify-center rounded-full" style={{ background: well, color: designed ? "#17120f" : accent }}>
                  {row.type === "email" ? <Mail className="h-5 w-5" /> : <SocialLinkIcon type={row.type} className="h-5 w-5" />}
                </span>
                <span className="max-w-full truncate text-center">{row.label || row.type}</span>
              </a>
            ))}
          </div>
        ) : null}
        {form.bio ? (
          <div className="mt-8 rounded-xl border border-[#e2e8f0]/70 bg-white px-4 py-3 text-[#475569] shadow-[0_1px_1px_rgba(0,0,0,0.05)]">
            <p className="text-lg font-semibold leading-5">{fieldCaption(form, "headline", "About Me")}</p>
            <p className="mt-3 text-[12.5px] leading-5">{form.bio}</p>
          </div>
        ) : null}
        {tags.length ? (
          <div className="mt-4 flex gap-3.5 overflow-hidden">
            {tags.map((tag) => (
              <span key={tag} className="shrink-0 rounded-full px-6 py-1.5 text-[10px] leading-4" style={{ background: tagBg, color: tagInk }}>
                {tag}
              </span>
            ))}
          </div>
        ) : null}
        {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
          <div className="mt-6 flex justify-center">
            <CardQr value={qrValue} form={form} colors={colors} size={96} />
          </div>
        ) : null}
        {showConnectAction(form, requireCardActions) ? (
          <button type="button" onClick={onLeadCapture} className="mt-4 flex h-12 w-full items-center justify-center rounded-full text-sm font-medium" style={{ backgroundColor: accent, color: buttonInk }}>
            {connectButtonLabel(form)}
          </button>
        ) : null}
      </div>
      <div className="pointer-events-none absolute left-[13px] top-[237px] z-10 h-[124px] w-[124px] overflow-hidden rounded-full border-4 bg-[#cfc8c2]" style={{ borderColor: sheet }}>
        <CoverPhoto src={photoSrc(form) || bannerSrc(form)} name={name} className="object-[center_20%]" />
      </div>
    </div>
  );
}

export function Template41({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const designedBg = "#f4f7ff";
  const designedPrimary = "#14b8a6";
  const custom = hasCustomShell(colors, designedBg);
  const flat = shellFlat(colors, designedBg);
  const primary = (colors.primary || designedPrimary).trim();
  const themed = primary.toLowerCase() !== designedPrimary;
  const designed = !themed && !custom;
  const accent = themed ? primary : custom ? flat : designedPrimary;
  const page = custom
    ? shellBackground(colors, designedBg)
    : "linear-gradient(180deg, #e7fbff 0%, #f4f7ff 46%, #f4f0ff 100%)";
  const ink = custom ? inkOn(flat) : "#0f172a";
  const muted = custom ? mixHex(ink, flat, 0.38) : "#475569";
  const role = designed ? "#0f766e" : inkOn(accent) === "#ffffff" ? accent : mixHex(accent, "#0f172a", 0.28);
  const ring = designed
    ? "linear-gradient(135deg, #2dd4bf 0%, #6ee7b7 50%, #6366f1 100%)"
    : `linear-gradient(135deg, ${accent} 0%, ${mixHex(accent, "#ffffff", 0.38)} 52%, ${mixHex(accent, "#000000", 0.16)} 100%)`;
  const cta = designed
    ? "linear-gradient(90deg, #14b8a6 0%, #0d9488 50%, #4f46e5 100%)"
    : `linear-gradient(90deg, ${accent} 0%, ${mixHex(accent, "#000000", 0.14)} 48%, ${mixHex(accent, "#ffffff", 0.22)} 100%)`;
  const well = (hex: string) => (designed ? hex : mixHex(accent, "#ffffff", 0.84));
  const mark = (hex: string) => (designed ? hex : accent);
  const badgeBg = designed ? "#fef3c7" : mixHex(accent, "#ffffff", 0.75);
  const badgeInk = designed ? "#78350f" : mixHex(accent, "#17120f", 0.4);
  const name = form.full_name?.trim() || "Your name";
  const meeting = form.social_links?.find((row) => row.type === "calendly");
  const deck = form.social_links?.find((row) => row.type === "link");
  const socials = iconSocials(form).filter((row) => row.type === "linkedin" || row.type === "twitter").slice(0, 2);
  const showQr = !hideQr && !suppressCardQr && Boolean(qrValue);
  const phone = phoneLine(form);
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden px-6 pb-8 pt-4")} style={{ background: page, color: ink }}>
      <div className="pointer-events-none absolute -top-16 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full blur-3xl" style={{ background: designed ? "#2dd4bf" : accent, opacity: 0.28 }} />
      <div className="pointer-events-none absolute -right-16 top-96 h-64 w-64 rounded-full blur-3xl" style={{ background: designed ? "#a5b4fc" : mixHex(accent, "#ffffff", 0.25), opacity: 0.55 }} />
      <div className="relative mb-4">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={custom ? flat : designedBg} />
      </div>
      <div className="relative mx-auto w-fit">
        <div className="absolute -inset-2 rounded-full opacity-40 blur-md" style={{ background: ring }} />
        <div className="relative rounded-full p-1 shadow-lg" style={{ background: ring }}>
          <div className="h-[128px] w-[128px] overflow-hidden rounded-full bg-white shadow-[0_0_0_2px_rgba(255,255,255,0.85)]">
            <CoverPhoto src={photoSrc(form) || bannerSrc(form)} name={name} className="object-[center_15%]" />
          </div>
        </div>
        {form.card_title ? (
          <p className="absolute -bottom-1 -left-3 flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold" style={{ background: badgeBg, color: badgeInk, borderColor: designed ? "#fcd34d" : mixHex(accent, "#ffffff", 0.45) }}>
            <BadgeCheck className="h-3 w-3" /> {form.card_title}
          </p>
        ) : null}
      </div>
      <div className="relative mt-5 flex items-center justify-center gap-1.5">
        <h1 className="text-2xl font-bold tracking-tight">{name}</h1>
        <BadgeCheck className="h-5 w-5" style={{ color: role }} />
      </div>
      {roleWithCompany(form) ? <p className="text-center text-[12px] font-bold uppercase tracking-[0.12em]" style={{ color: role }}>{roleWithCompany(form)}</p> : null}
      {form.bio ? <p className="mx-auto mt-2 max-w-[320px] text-center text-[13px] leading-5" style={{ color: muted }}>{form.bio}</p> : null}
      <div className="relative mt-5 flex flex-col gap-2">
      <button type="button" onClick={onSaveContact} className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full text-sm font-semibold" style={{ background: cta, color: inkOn(accent) }}>
        <UserPlus className="h-4 w-4" /> {saveContactLabel(form, "Save Contact to Phone")}
      </button>
      {showConnectAction(form, requireCardActions) ? (
        <button type="button" onClick={onLeadCapture} className="flex h-12 w-full items-center justify-center rounded-full border text-sm font-semibold" style={{ borderColor: accent, color: accent }}>
          {connectButtonLabel(form)}
        </button>
      ) : null}
      </div>
      <div className="relative mt-3 grid grid-cols-3 gap-2">
        {[
          { icon: <Phone className="h-4 w-4" />, label: fieldCaption(form, "phone", "Call"), href: "", wash: "#f0fdfa", tint: "#0f766e" },
          { icon: <Mail className="h-4 w-4" />, label: fieldCaption(form, "email", "Email"), href: "", wash: "#eef2ff", tint: "#4f46e5" },
          { icon: <Share2 className="h-4 w-4" />, label: fieldCaption(form, "website", "Share"), href: siteHref(form.website), wash: "#f5f3ff", tint: "#7c3aed" },
        ].map((item) => (
          item.href ? (
            <a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center rounded-xl border border-[#e2e8f0] bg-white px-1 py-2.5 text-[11px] font-semibold text-[#334155] shadow-sm">
              <span className="mb-1 flex h-8 w-8 items-center justify-center rounded-full" style={{ background: well(item.wash), color: mark(item.tint) }}>{item.icon}</span>
              {item.label}
            </a>
          ) : (
            <div key={item.label} className="flex cursor-default select-text flex-col items-center rounded-xl border border-[#e2e8f0] bg-white px-1 py-2.5 text-[11px] font-semibold text-[#334155] shadow-sm">
              <span className="mb-1 flex h-8 w-8 items-center justify-center rounded-full" style={{ background: well(item.wash), color: mark(item.tint) }}>{item.icon}</span>
              {item.label}
            </div>
          )
        ))}
      </div>
      <div className="relative mt-5 space-y-1 rounded-2xl border border-[#e2e8f0] bg-white p-2.5 shadow-sm">
        {phone ? (
          <div className="flex cursor-default select-text items-center justify-between rounded-xl px-2 py-2">
            <span className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full" style={{ background: well("#f0fdfa"), color: mark("#0f766e") }}><Phone className="h-3.5 w-3.5" /></span>
              <span><span className="block text-[10px] text-[#64748b]">{fieldCaption(form, "phone", "Direct Mobile")}</span><span className="text-xs font-semibold text-[#0f172a]">{linkText(form, phone)}</span></span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-[#94a3b8]" />
          </div>
        ) : null}
        {form.work_email ? (
          <div className="flex cursor-default select-text items-center justify-between rounded-xl px-2 py-2">
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ background: well("#eef2ff"), color: mark("#4f46e5") }}><Mail className="h-3.5 w-3.5" /></span>
              <span className="min-w-0"><span className="block text-[10px] text-[#64748b]">{fieldCaption(form, "email", "Founder Direct")}</span><span className="block truncate text-xs font-semibold text-[#0f172a]">{linkText(form, form.work_email)}</span></span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" />
          </div>
        ) : null}
        {meeting?.url ? (
          <a href={siteHref(meeting.url)} className="flex items-center justify-between rounded-xl border px-2 py-2" style={{ background: designed ? "rgba(240,253,250,0.7)" : mixHex(accent, "#ffffff", 0.88), borderColor: designed ? "#99f6e4" : mixHex(accent, "#ffffff", 0.55) }}>
            <span className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full text-white" style={{ background: accent }}><Calendar className="h-3.5 w-3.5" /></span>
              <span>
                <span className="block text-[10px] font-bold uppercase" style={{ color: role }}>Priority Access</span>
                <span className="text-xs font-bold text-[#0f172a]">{meeting.label || "Book Meeting"}</span>
              </span>
            </span>
            <span className="rounded-full border bg-white px-2 py-0.5 text-[10px] font-bold" style={{ color: role, borderColor: designed ? "#5eead4" : mixHex(accent, "#ffffff", 0.5) }}>{linkText(form, meeting.url, siteLabel)}</span>
          </a>
        ) : null}
        {deck?.url ? (
          <a href={siteHref(deck.url)} className="flex items-center justify-between rounded-xl px-2 py-2">
            <span className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full" style={{ background: well("#fffbeb"), color: mark("#d97706") }}><FileText className="h-3.5 w-3.5" /></span>
              <span><span className="block text-[10px] text-[#64748b]">{fieldCaption(form, "headline", "Confidential Overview")}</span><span className="text-xs font-semibold text-[#0f172a]">{deck.label || "Investor Deck"}</span></span>
            </span>
            <ExternalLink className="h-3.5 w-3.5 text-[#94a3b8]" />
          </a>
        ) : null}
        {form.website ? (
          <a href={siteHref(form.website)} className="flex items-center justify-between rounded-xl px-2 py-2">
            <span className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full" style={{ background: well("#ecfdf5"), color: mark("#059669") }}><Globe className="h-3.5 w-3.5" /></span>
              <span><span className="block text-[10px] text-[#64748b]">{fieldCaption(form, "website", "Platform")}</span><span className="text-xs font-semibold text-[#0f172a]">{linkText(form, form.website, siteLabel)}</span></span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-[#94a3b8]" />
          </a>
        ) : null}
        {form.location ? (
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full" style={{ background: well("#fff1f2"), color: mark("#f43f5e") }}><MapPin className="h-3.5 w-3.5" /></span>
            <span><span className="block text-[10px] text-[#64748b]">{fieldCaption(form, "location", "SF Headquarters")}</span><span className="text-xs font-medium text-[#334155]">{form.location}</span></span>
          </div>
        ) : null}
      </div>
      {socials.length ? (
        <div className="relative mt-3 grid grid-cols-2 gap-2">
          {socials.map((row) => (
            <a key={row.type} href={siteHref(row.url)} className="flex items-center gap-2.5 rounded-xl border border-[#e2e8f0] bg-white p-2.5 shadow-sm">
              <span className="flex h-6 w-6 items-center justify-center rounded text-[#0f172a]" style={{ background: row.type === "linkedin" ? (designed ? "rgba(10,102,194,0.12)" : well("#e0f2fe")) : well("#f1f5f9"), color: mark(row.type === "linkedin" ? "#0a66c2" : "#0f172a") }}>
                <SocialLinkIcon type={row.type} className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[10px] text-[#64748b]">{row.type === "twitter" ? "Twitter / X" : "LinkedIn"}</span>
                <span className="block truncate text-[11px] font-semibold text-[#1e293b]">{row.label || linkText(form, row.url, siteLabel)}</span>
              </span>
            </a>
          ))}
        </div>
      ) : null}
      {showQr ? (
        <div className="relative mt-5 rounded-2xl border border-[#e2e8f0] bg-white px-4 py-4 text-center shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.08em]" style={{ color: role }}>{fieldCaption(form, "event", "Scan to share this card")}</p>
          <p className="mt-1 text-[11px] text-[#64748b]">Scan to save founder vCard & pitch materials</p>
          <div className="mx-auto mt-3 w-fit rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3">
            <CardQr value={qrValue} form={form} colors={colors} size={112} />
          </div>
          {form.website ? <p className="mt-3 text-[11px] text-[#64748b]">{linkText(form, form.website, siteLabel)}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export function Template42({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const designedBg = "#f5f5f5";
  const designedPrimary = "#fac607";
  const custom = hasCustomShell(colors, designedBg);
  const flat = shellFlat(colors, designedBg);
  const primary = (colors.primary || designedPrimary).trim();
  const themed = primary.toLowerCase() !== designedPrimary;
  const designed = !themed && !custom;
  const page = custom ? shellBackground(colors, designedBg) : designedBg;
  const pageInk = custom ? inkOn(flat) : "#171717";
  const band = custom ? mixHex(flat, pageInk, 0.16) : themed ? primary : designedPrimary;
  const buttonFill = primary.toLowerCase() === flat.toLowerCase() ? mixHex(primary, pageInk, 0.42) : primary;
  const buttonInk = inkOn(buttonFill);
  const bandInk = designed ? "#0e0e0e" : inkOn(band);
  const bandMuted = designed ? "#312f2f" : mixHex(bandInk, band, 0.18);
  const tile = designed ? "#5c5c5c" : mixHex(flat, pageInk, 0.2);
  const name = form.full_name?.trim() || "Your name";
  const actions = iconSocials(form).slice(0, 4);
  const shown = new Set(actions.map((row) => String(row.type || "").toLowerCase()));
  const email = (form.work_email || "").trim() || socialValue(form, "email").replace(/^mailto:/i, "");
  const phone = phoneLine(form) || socialValue(form, "phone").replace(/^tel:/i, "");
  const website = (form.website || "").trim() || (shown.has("website") ? "" : socialValue(form, "website"));
  const details = [
    email ? { key: "email", text: linkText(form, email), href: "", icon: <AtSign className="h-4 w-4" /> } : null,
    phone ? { key: "phone", text: linkText(form, phone), href: "", icon: <Phone className="h-4 w-4" /> } : null,
    website ? { key: "website", text: linkText(form, website, siteLabel), href: siteHref(website), icon: <Globe className="h-4 w-4" /> } : null,
    form.location?.trim() ? { key: "location", text: form.location.trim(), href: "", icon: <MapPin className="h-4 w-4" /> } : null,
    ...iconSocials(form)
      .filter((row) => !shown.has(String(row.type || "").toLowerCase()) && !["email", "phone", "website"].includes(String(row.type || "").toLowerCase()))
      .slice(0, 3)
      .map((row) => ({
        key: `${row.type}-${row.label || row.url}`,
        text: row.label || linkText(form, row.url, siteLabel),
        href: siteHref(row.url),
        icon: <SocialLinkIcon type={row.type} className="h-4 w-4" />,
      })),
  ].filter((row): row is { key: string; text: string; href: string; icon: ReactNode } => Boolean(row));
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden rounded-[16px] border")} style={{ background: page, color: pageInk, borderColor: designed ? "#000000" : mixHex(pageInk, flat, 0.55) }}>
      <div className="pointer-events-none absolute -left-[88px] -top-[130px] h-[310px] w-[560px] -rotate-[19deg]" style={{ background: band }} />
      <div className="relative h-[250px] px-5 pt-5">
        <CompanyLogoMark logo={form.company_logo} website={form.website} base={band} className="mb-4" />
        <div className="max-w-[188px]">
          <p className="text-[30px] font-semibold leading-none" style={{ color: bandInk }}>{name}</p>
          {form.designation ? <p className="mt-1.5 text-[22px] leading-tight" style={{ color: bandMuted }}>{form.designation}</p> : null}
          {form.company_name ? <p className="text-base font-semibold" style={{ color: bandMuted }}>{form.company_name}</p> : null}
        </div>
        <div className="absolute right-4 top-[108px] h-[132px] w-[132px] overflow-hidden rounded-full bg-[#444]">
          <CoverPhoto src={photoSrc(form) || bannerSrc(form)} name={name} className="object-[center_18%]" />
        </div>
      </div>
      <div className="relative px-4 pb-6">
        {actions.length ? (
          <div className="flex justify-center gap-8">
            {actions.map((row) => {
              const type = String(row.type || "").toLowerCase();
              return (
                <a key={type + row.label} href={siteHref(row.url)} className="flex h-[52px] w-[52px] items-center justify-center rounded-lg" style={{ background: tile, color: inkOn(tile) }}>
                  {type === "calendly" ? <Calendar className="h-6 w-6" /> : type === "link" ? <FileText className="h-6 w-6" /> : type === "website" ? <Globe className="h-6 w-6" /> : <SocialLinkIcon type={type} className="h-6 w-6" />}
                </a>
              );
            })}
          </div>
        ) : null}
        {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
          <div className="mt-6 flex justify-center">
            <CardQr value={qrValue} form={form} colors={colors} size={96} />
          </div>
        ) : null}
        {requireCardActions ? (
          <div className="mt-6 flex flex-col gap-2">
            <button type="button" onClick={onSaveContact} className="flex h-12 w-full items-center justify-center rounded-full border text-sm font-medium" style={{ borderColor: buttonFill, color: buttonFill }}>
              {saveContactLabel(form, "Save contact")}
            </button>
            {showConnectAction(form, requireCardActions) ? (
              <button type="button" onClick={onLeadCapture} className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-medium" style={{ backgroundColor: buttonFill, color: buttonInk }}>
                {connectButtonLabel(form, "Visit Our Booth")} <ChevronRight className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ) : (
        <button type="button" onClick={onLeadCapture} className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-medium" style={{ backgroundColor: buttonFill, color: buttonInk }}>
          {buttonLabel(form, "Visit Our Booth")} <ChevronRight className="h-4 w-4" />
        </button>
        )}
        {details.length ? (
          <div className="mt-4 space-y-3">
            {details.map((row) => {
              const body = (
                <>
                  <span className="flex min-w-0 items-center gap-4">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: buttonFill, color: buttonInk }}>{row.icon}</span>
                    <span className="truncate">{row.text}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0" />
                </>
              );
              return row.href ? (
                <a key={row.key} href={row.href} className="flex items-center justify-between gap-3 text-sm font-medium">{body}</a>
              ) : (
                <div key={row.key} className="flex cursor-default select-text items-center justify-between gap-3 text-sm font-medium">{body}</div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TimelineCard({
  form,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  tone,
}: TemplateProps & { tone: "cobalt" | "crimson" | "lime" }) {
  const dark = tone === "lime";
  const defaultPrimary = tone === "cobalt" ? "#1e40af" : tone === "crimson" ? "#dc2626" : "#a3e635";
  const defaultAccent = tone === "cobalt" ? "#06b6d4" : defaultPrimary;
  const themed = (colors.primary || "").toLowerCase() !== defaultPrimary.toLowerCase();
  const accent = themed ? colors.primary || defaultAccent : defaultAccent;
  const shell = shellBackground(colors, dark ? "#0f172a" : "#ffffff");
  const ink = tone === "cobalt" ? "#1e40af" : dark ? "#f8fafc" : "#1e293b";
  const name = form.full_name?.trim() || "Your name";
  const parts = nameParts(name);
  const hours = socialValue(form, "hours");
  const socials = iconSocials(form).slice(0, 4);
  const rows = [
    { label: "Mobile", value: linkText(form, phoneLine(form)), icon: <Phone className="h-4 w-4" />, href: "" },
    { label: "Email", value: linkText(form, form.work_email), icon: <Mail className="h-4 w-4" />, href: "" },
    { label: "Website", value: linkText(form, form.website, siteLabel), icon: <Globe className="h-4 w-4" />, href: siteHref(form.website) },
    { label: "Location", value: form.location, icon: <MapPin className="h-4 w-4" />, href: "" },
    { label: (form.social_links || []).find((row) => String(row.type || "").toLowerCase() === "hours")?.label || "Working Hours", value: hours, icon: <Clock className="h-4 w-4" />, href: "" },
  ].filter((row) => row.value);
  const company = (form.company_name || "").trim();
  const [brand, ...rest] = company.split(" ");
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden px-6 pb-10 pt-8", dark ? "bg-[#0f172a] text-white" : "bg-white text-[#1e293b]")} style={{ background: shell, color: hasCustomShell(colors, dark ? "#0f172a" : "#ffffff") ? inkOn(colors.background || colors.waveStart || (dark ? "#0f172a" : "#ffffff")) : undefined }}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Mark color={tone === "cobalt" ? "#1e40af" : accent} />
          {company ? (
          <span className="text-[13px] font-bold leading-4" style={{ color: ink }}>
            {brand}{rest.length ? <><br />{rest.join(" ")}</> : null}
          </span>
          ) : null}
        </div>
        {form.card_title?.trim() ? (
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px]", dark ? "border border-[#334155] bg-[#1e293b] text-[#cbd5e1]" : "bg-[#f1f5f9] text-[#334155]")}>
          <span className="h-2 w-2 rounded-full bg-[#22c55e]" style={dark ? { background: accent, boxShadow: `0 0 8px ${accent}` } : undefined} />
          {form.card_title}
        </span>
        ) : null}
      </div>
      <div className="mt-6 flex items-center justify-between gap-3">
        <div className="min-w-0">
          {form.designation ? <p className={cn("text-[10px] font-bold tracking-[0.18em]", dark ? "text-[#94a3b8]" : "text-[#64748b]")}>{form.designation.toUpperCase()}</p> : null}
          <p className="text-[40px] font-extrabold leading-[0.95] tracking-tight" style={{ color: ink }}>{parts.first}</p>
          {parts.rest ? <p className="text-[40px] font-extrabold leading-[0.95] tracking-tight" style={{ color: accent }}>{parts.rest}</p> : null}
          <p className={cn("mt-1 text-sm", dark ? "text-[#94a3b8]" : "text-[#64748b]")}>{form.designation}</p>
          <span className="mt-2 block h-0.5 w-7 rounded-full" style={{ background: accent }} />
          <div className="mt-3 flex items-center gap-2 text-[11px] font-bold" style={{ color: ink }}>
            <Mark color={tone === "cobalt" ? "#1e40af" : accent} />
            {company ? <span>{brand}{rest.length ? <><br />{rest.join(" ")}</> : null}</span> : null}
          </div>
        </div>
        <div className="relative h-[230px] w-[150px] shrink-0">
          <div className="absolute right-0 top-0 h-[220px] w-[150px] rounded-[24px]" style={{ background: dark ? "#1e293b" : tone === "crimson" ? "#1e293b" : "#1e40af" }} />
          <div className="absolute bottom-2 left-0 h-14 w-12 rounded-2xl" style={{ background: accent }} />
          <div className={cn("absolute left-1 top-3 h-[210px] w-[140px] overflow-hidden rounded-[22px]", tone !== "cobalt" && "grayscale")}>
            <CoverPhoto src={photoSrc(form)} name={name} />
          </div>
          <span className="absolute -right-1 top-0 flex h-10 w-10 items-center justify-center rounded-xl text-lg font-bold" style={{ background: accent, color: dark ? "#020617" : "#fff" }}>+</span>
        </div>
      </div>
      <div className="relative mt-4 space-y-3">
        <span className="absolute bottom-4 left-[16px] top-4 w-px" style={{ background: dark ? "#334155" : "#e2e8f0" }} />
        {rows.map((row, index) => {
          const body = (
            <>
              <span className="z-[1] ml-2 h-2.5 w-2.5 rounded-full border-2" style={{ background: index % 2 === 0 ? accent : dark ? "#64748b" : ink, borderColor: dark ? "#0f172a" : "#fff" }} />
              <span className={cn("flex h-11 w-11 items-center justify-center rounded-2xl", dark ? "border border-[#334155] bg-[#1e293b]" : index % 2 === 0 ? "bg-[#ecfeff]" : "bg-[#eef2ff]")} style={tone === "crimson" ? { background: index % 2 === 0 ? "#fef2f2" : "#f1f5f9" } : undefined}>
                <span style={{ color: accent }}>{row.icon}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-[11px]", dark ? "text-[#94a3b8]" : "text-[#64748b]")}>{row.label}</span>
                <span className="block truncate text-[13.5px] font-bold" style={{ color: ink }}>{row.value}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#94a3b8]" />
            </>
          );
          return row.href ? (
            <a key={row.label} href={row.href} target="_blank" rel="noopener noreferrer" className="relative flex items-center gap-3">
              {body}
            </a>
          ) : (
            <div key={row.label} className="relative flex cursor-default select-text items-center gap-3">
              {body}
            </div>
          );
        })}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" onClick={onLeadCapture} className="flex h-12 items-center justify-between rounded-xl px-3 text-xs font-semibold" style={{ background: tone === "cobalt" ? "#1e40af" : dark ? accent : "#1e293b", color: dark ? "#020617" : "#fff" }}>
          <span className="flex items-center gap-1"><Calendar className="h-4 w-4" /> Book meeting</span>
          <ChevronRight className="h-4 w-4" />
        </button>
        <button type="button" onClick={onSaveContact} className={cn("flex h-12 items-center justify-between rounded-xl border px-3 text-xs font-semibold", dark ? "border-[#334155] bg-[#1e293b] text-white" : "bg-white")} style={{ borderColor: tone === "cobalt" ? "#1e40af" : undefined, color: dark ? "#fff" : ink }}>
          <span className="flex items-center gap-1"><Download className="h-4 w-4" /> {buttonLabel(form, "Save contact")}</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <p className={cn("mb-3 mt-5 text-[10px] font-bold tracking-[0.18em]", dark ? "text-[#94a3b8]" : "text-[#64748b]")}>{fieldCaption(form, "headline", "CONNECT")}</p>
      <div className="flex gap-3">
        {socials.map((row) => (
          <a key={row.type} href={siteHref(row.url)} className={cn("flex h-14 w-14 items-center justify-center rounded-xl border", dark ? "border-[#334155] bg-[#1e293b]" : "bg-white shadow-sm")}>
            <SocialLinkIcon type={row.type} className="h-5 w-5" />
          </a>
        ))}
      </div>
      <div className="pointer-events-none absolute -bottom-16 -right-16 h-52 w-52 rounded-full" style={{ background: dark ? "rgba(30,41,59,0.8)" : tone === "crimson" ? "rgba(254,226,226,0.7)" : "#ecfeff" }} />
      <div className="pointer-events-none absolute -bottom-8 -right-6 h-36 w-20 rounded-tl-[36px]" style={{ background: accent }} />
    </div>
  );
}

const SOCIAL_TINT: Record<string, { bg: string; border: string; color: string }> = {
  whatsapp: { bg: "rgba(37,211,102,0.1)", border: "rgba(37,211,102,0.25)", color: "#25d366" },
  linkedin: { bg: "rgba(0,119,181,0.1)", border: "rgba(0,119,181,0.25)", color: "#0077b5" },
  instagram: { bg: "rgba(225,48,108,0.1)", border: "rgba(225,48,108,0.25)", color: "#e1306c" },
  facebook: { bg: "rgba(24,119,242,0.1)", border: "rgba(24,119,242,0.25)", color: "#1877f2" },
};

export function Template43({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const designedBg = "#ffffff";
  const cobalt = "#1e40af";
  const cyan = "#06b6d4";
  const custom = hasCustomShell(colors, designedBg);
  const flat = shellFlat(colors, designedBg);
  const primary = (colors.primary || cobalt).trim();
  const themed = primary.toLowerCase() !== cobalt;
  const designed = !themed && !custom;
  const page = custom ? shellBackground(colors, designedBg) : designedBg;
  const pageInk = custom ? inkOn(flat) : "#0f172a";
  const muted = custom ? mixHex(pageInk, flat, 0.42) : "#64748b";
  const brand = themed ? primary : designed ? cobalt : mixHex(flat, pageInk, 0.55);
  const highlight = designed ? cyan : themed ? mixHex(primary, "#ffffff", 0.32) : mixHex(flat, pageInk, 0.38);
  const buttonFill = brand.toLowerCase() === flat.toLowerCase() ? mixHex(brand, pageInk, 0.45) : brand;
  const buttonInk = inkOn(buttonFill);
  const name = form.full_name?.trim() || "Your name";
  const parts = nameParts(name);
  const company = (form.company_name || "").trim();
  const [brandName, ...restName] = company.split(" ");
  const companyRest = restName.join(" ");
  const hours = socialValue(form, "hours");
  const socials = iconSocials(form).slice(0, 4);
  const rows = [
    { label: "Mobile", value: linkText(form, phoneLine(form)), icon: <Phone className="h-5 w-5" />, href: "" },
    { label: "Email", value: linkText(form, form.work_email), icon: <Mail className="h-5 w-5" />, href: "" },
    { label: "Website", value: linkText(form, form.website, siteLabel), icon: <Globe className="h-5 w-5" />, href: siteHref(form.website) },
    { label: "Location", value: form.location, icon: <MapPin className="h-5 w-5" />, href: "" },
    { label: (form.social_links || []).find((row) => String(row.type || "").toLowerCase() === "hours")?.label || "Working Hours", value: hours, icon: <Clock className="h-5 w-5" />, href: "" },
  ].filter((row) => row.value);
  const uploadedLogo = (form.company_logo || "").trim();
  const logo = uploadedLogo ? (
    <CompanyLogoMark logo={uploadedLogo} website={form.website} base={flat}>
      <span />
    </CompanyLogoMark>
  ) : (
    <span className="flex items-center gap-2">
      <Mark color={designed ? cobalt : brand} />
      {company ? (
      <span className="text-[13px] font-bold leading-4" style={{ color: designed ? cobalt : brand }}>
        {brandName}{companyRest ? <><br />{companyRest}</> : null}
      </span>
      ) : null}
    </span>
  );
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden bg-white px-6 pb-10 pt-8")} style={{ background: page, color: pageInk }}>
      <div className="pointer-events-none absolute -bottom-16 -right-16 h-52 w-52 rounded-full" style={{ background: designed ? "#ecfeff" : mixHex(highlight, "#ffffff", 0.72) }} />
      <div className="pointer-events-none absolute -bottom-6 -right-4 h-40 w-24 rounded-tl-[36px]" style={{ background: highlight }} />
      <div className="relative flex items-center justify-between">
        {logo}
        {form.card_title?.trim() ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f1f5f9] bg-[#f4f7fb]/80 px-3 py-1.5 text-[11px] font-medium text-[#334155] shadow-sm" style={custom ? { background: mixHex(flat, "#ffffff", 0.82), color: inkOn(mixHex(flat, "#ffffff", 0.82)), borderColor: "transparent" } : undefined}>
          <span className="h-2 w-2 rounded-full bg-[#22c55e]" />
          {form.card_title}
        </span>
        ) : null}
      </div>
      <div className="relative mt-4 flex items-center justify-between gap-2">
        <div className="min-w-0 max-w-[180px]">
          {form.designation ? <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: muted }}>{form.designation.toUpperCase()}</p> : null}
          <p className="mt-1 text-[40px] font-extrabold leading-[0.92] tracking-tight" style={{ color: designed ? cobalt : brand }}>{parts.first}</p>
          {parts.rest ? <p className="text-[40px] font-extrabold leading-[0.92] tracking-tight" style={{ color: highlight }}>{parts.rest}</p> : null}
          {form.designation ? <p className="mt-2 text-[13.5px] font-medium" style={{ color: muted }}>{form.designation}</p> : null}
          <span className="mt-2 block h-0.5 w-7 rounded-full" style={{ background: highlight }} />
          {form.company_name ? (
            <p className="mt-3 text-[13px] font-bold" style={{ color: designed ? cobalt : brand }}>{form.company_name}</p>
          ) : null}
        </div>
        <div className="relative h-[230px] w-[156px] shrink-0">
          <div className="absolute right-0 top-0 h-[214px] w-[148px] rounded-xl" style={{ background: designed ? cobalt : brand }} />
          <div className="absolute -left-1 bottom-3 h-14 w-12 rounded-md" style={{ background: highlight }} />
          <div className="absolute right-2 top-2 h-[206px] w-[128px] overflow-hidden rounded-xl bg-[#dbe4f0] shadow-md">
            <CoverPhoto src={photoSrc(form) || bannerSrc(form)} name={name} className="object-[center_18%]" />
          </div>
          <span className="absolute -right-1 -top-1 flex h-10 w-10 items-center justify-center rounded-md text-xl font-bold text-white" style={{ background: highlight }}>+</span>
        </div>
      </div>
      <div className="relative mt-5">
        <span className="absolute bottom-6 left-[16px] top-6 w-px" style={{ background: custom ? mixHex(pageInk, flat, 0.72) : "#d8dbde" }} />
        <div className="space-y-4">
          {rows.map((row, index) => {
            const cyanDot = index % 2 === 0;
            const dot = designed ? (cyanDot ? "#6fe7fc" : "#668aff") : cyanDot ? highlight : brand;
            const well = designed ? (cyanDot ? "#ecfeff" : "#e8edfd") : mixHex(dot, "#ffffff", 0.82);
            const content = (
              <>
                <span className="z-[1] ml-3 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: dot }} />
                <span className="ml-3.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px]" style={{ background: well, color: designed ? cobalt : brand }}>
                  {row.icon}
                </span>
                <span className="min-w-0 flex-1 pl-3.5">
                  <span className="block text-[11px]" style={{ color: muted }}>{row.label}</span>
                  <span className="block truncate text-[13.5px] font-bold" style={{ color: designed ? cobalt : brand }}>{row.value}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0" style={{ color: muted }} />
              </>
            );
            return row.href ? (
              <a key={row.label} href={row.href} target="_blank" rel="noopener noreferrer" className="relative flex items-center">
                {content}
              </a>
            ) : (
              <div key={row.label} className="relative flex cursor-default select-text items-center">
                {content}
              </div>
            );
          })}
        </div>
      </div>
      {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
        <div className="relative mt-5 flex justify-center">
          <CardQr value={qrValue} form={form} colors={colors} size={96} />
        </div>
      ) : null}
      <div className={cn("relative mt-5 grid gap-3.5", showConnectAction(form, requireCardActions, true) ? "grid-cols-2" : "grid-cols-1")}>
        {showConnectAction(form, requireCardActions, true) ? (
        <button type="button" onClick={onLeadCapture} className="flex h-[52px] items-center justify-between rounded-xl px-4 text-[12.5px] font-semibold" style={{ backgroundColor: buttonFill, color: buttonInk }}>
          <span className="flex items-center gap-2"><Calendar className="h-4 w-4" /> {connectButtonLabel(form, "Book Meeting")}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
        ) : null}
        <button type="button" onClick={onSaveContact} className="flex h-[52px] items-center justify-between rounded-xl border bg-white px-4 text-[12.5px] font-semibold" style={{ borderColor: buttonFill, color: buttonFill }}>
          <span className="flex items-center gap-2"><Download className="h-4 w-4" /> {saveContactLabel(form, "Save Contact")}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="relative mb-3 mt-5 text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: muted }}>{fieldCaption(form, "headline", "Connect")}</p>
      <div className="relative flex gap-3">
        {socials.map((row) => {
          const tint = designed ? SOCIAL_TINT[String(row.type || "").toLowerCase()] : undefined;
          return (
            <a key={row.type} href={siteHref(row.url)} className="flex h-14 w-14 items-center justify-center rounded-xl border shadow-sm" style={{ background: tint?.bg || mixHex(buttonFill, "#ffffff", 0.86), borderColor: tint?.border || mixHex(buttonFill, "#ffffff", 0.7), color: tint?.color || buttonFill }}>
              <SocialLinkIcon type={row.type} className="h-6 w-6" />
            </a>
          );
        })}
      </div>
    </div>
  );
}

export function Template44(props: TemplateProps) {
  return <TimelineCard {...props} tone="crimson" />;
}

export function Template45(props: TemplateProps) {
  return <TimelineCard {...props} tone="lime" />;
}
