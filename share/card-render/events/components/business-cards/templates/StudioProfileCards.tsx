// Vendored from frontend/components/business-cards/templates/StudioProfileCards.tsx by scripts/sync-card-render.sh — do not edit here.
import { Poppins } from "next/font/google";
import type { CSSProperties, ReactNode } from "react";
import {
  AtSign,
  ArrowRight,
  BadgeCheck,
  Calendar,
  ChevronRight,
  Clock,
  Contact,
  Download,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Link2,
  Mail,
  MapPin,
  MoreHorizontal,
  Phone,
  Plus,
  Send,
  Share2,
  Sparkles,
} from "lucide-react";
import type { BusinessCard, TemplateProps } from "../types";
import { DEFAULT_COLORS, buttonLabel, fieldCaption, hasCustomShell, inkOn, mixHex, paintBackground, shellBackground, shellFlat } from "../color-palettes";
import { connectButtonLabel, saveContactLabel, showConnectAction } from "../individualCardActions";
import { CardTemplateAvatar } from "../CardTemplateAvatar";
import { SocialLinkIcon } from "../SocialLinkIcon";
import CardQr from "./CardQr";
import { cn } from "@/card-render/events/lib/utils";
import { CompanyLogoMark, roleWithCompany } from "./CardLogo";
import { linkText } from "../linkDisplay";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const HERO = "/card-art/studio-hero.jpg";
const PORTRAIT = "/card-art/studio-portrait.png";
const GRADIENT_COVER = "/card-art/gradient-profile.jpg";
const GLEN_COVER = "/card-art/glen-arch.jpg";
const SOPHIA_BANNER = "/card-art/sophia-banner.jpg";
const SOPHIA_LINKS = ["/card-art/sophia-portfolio.jpg", "/card-art/sophia-about.jpg", "/card-art/sophia-services.jpg"];
const JHON_COVER = "/card-art/jhon-portrait.jpg";
const OLIVIA_COVER = "/card-art/olivia-rose.jpg";
const SKIP = new Set([
  "department",
  "accreditations",
  "event",
  "event_date",
  "hours",
  "project",
  "caption",
]);

export const STUDIO_CARD_PREVIEWS: Record<string, Partial<BusinessCard>> = {
  "template-27": {
    full_name: "Charlotte Jones",
    designation: "Founder And Event Lead",
    company_name: "LensFold Studio",
    work_email: "charlotte.jones@quantumsync.com",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "quantumsync.ai",
    location: "Chennai, Tamilnadu",
    banner_image_url: HERO,
    avatar_url: PORTRAIT,
    social_links: [
      { type: "department", url: "Wedding, Birthday parties, Portraits, Portfolio shoots" },
      { type: "whatsapp", url: "https://wa.me/14155550142" },
      { type: "phone", url: "tel:+14155550142" },
      { type: "calendly", url: "https://calendly.com" },
      { type: "website", url: "https://quantumsync.ai" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "youtube", url: "https://youtube.com" },
      { type: "facebook", url: "https://facebook.com" },
      { type: "behance", url: "https://behance.net" },
    ],
  },
  "template-28": {
    full_name: "Charlotte Jones",
    designation: "Founder And Event Lead",
    company_name: "LensFold Studio",
    work_email: "charlotte.jones@quantumsync.com",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "quantumsync.ai",
    location: "Chennai, Tamilnadu",
    banner_image_url: HERO,
    avatar_url: PORTRAIT,
    social_links: [
      { type: "department", url: "Wedding, Birthday parties, Portraits, Portfolio shoots" },
      { type: "whatsapp", url: "https://wa.me/14155550142" },
      { type: "phone", url: "tel:+14155550142" },
      { type: "calendly", url: "https://calendly.com" },
      { type: "website", url: "https://quantumsync.ai" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "youtube", url: "https://youtube.com" },
      { type: "facebook", url: "https://facebook.com" },
      { type: "behance", url: "https://behance.net" },
    ],
  },
  "template-29": {
    full_name: "Charlotte Jones",
    designation: "Co-Founder",
    company_name: "QuantumSync Technologies",
    location: "San Francisco, CA",
    card_title: "Pana Outbound",
    work_email: "charlotte.jones@quantumsync.com",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "quantumsync.ai",
    social_links: [
      { type: "whatsapp", url: "https://wa.me/14155550142" },
      { type: "linkedin", url: "https://linkedin.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "behance", url: "https://behance.net" },
    ],
  },
  "template-30": {
    full_name: "Thara",
    designation: "Sales Consultant",
    bio: "Accelerating enterprise real-time observability and cloud telemetry for Fortune 500 engineering teams.",
    work_email: "charlotte.jones@quantumsync.com",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "Quzntumsync.ai",
    location: "Chennai, Tamilnadu",
    avatar_url: GRADIENT_COVER,
    social_links: [
      { type: "linkedin", url: "https://linkedin.com", label: "Linked In" },
      { type: "instagram", url: "https://instagram.com", label: "Instagram" },
      { type: "behance", url: "https://behance.net", label: "Behance" },
      { type: "project", url: "https://example.com", label: "First Project" },
      { type: "project", url: "https://example.com", label: "Second Project" },
      { type: "project", url: "https://example.com", label: "Third Project" },
    ],
  },
  "template-31": {
    full_name: "Glen Alexa",
    designation: "Visual Designer",
    company_name: "XYZ Agency",
    bio: "Turning ideas into visual experiences that people love.",
    work_email: "hello@reallygreatsite.com",
    location: "Chennai, India",
    card_title: "UI/UX Design",
    avatar_url: GLEN_COVER,
    social_links: [
      { type: "linkedin", url: "https://linkedin.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "behance", url: "https://behance.net" },
      { type: "dribbble", url: "https://dribbble.com" },
      { type: "website", url: "https://example.com" },
    ],
  },
  "template-32": {
    full_name: "Oliviya Wilson",
    designation: "Assistant manager",
    work_email: "charlotte.jones@quantumsync.com",
    phone_country_code: "+1",
    phone_number: "(415) 555-0142",
    website: "Quzntumsync.ai",
    location: "Quzntumsync.ai",
    social_links: [
      { type: "whatsapp", url: "https://wa.me/1" },
      { type: "phone", url: "tel:+14155550142" },
      { type: "calendly", url: "https://calendly.com" },
      { type: "website", url: "https://example.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "youtube", url: "https://youtube.com" },
      { type: "facebook", url: "https://facebook.com" },
      { type: "behance", url: "https://behance.net" },
    ],
  },
  "template-33": {
    full_name: "Chloe Moreau",
    designation: "Independent Brand & Product Designer",
    company_name: "Studio Forma Design",
    bio: "Crafting distinctive brand identities, design systems, and high-conversion digital experiences for early-stage tech unicorns.",
    card_title: "CRAFT",
    work_email: "hello@chloemoreau.design",
    phone_country_code: "+1",
    phone_number: "(212) 555-0182",
    location: "NY / Global Remote",
    website: "chloemoreau.design",
    social_links: [
      { type: "department", url: "Brand Identity, Design Systems, Mobile Apps, Creative Direction" },
      { type: "accreditations", url: "Pricing: Project-based & Weekly Retainer" },
      { type: "website", url: "https://chloemoreau.design", label: "Case Studies & Live Works" },
      { type: "behance", url: "https://behance.net/chloemoreau", label: "Visual Identity & UI Systems" },
      { type: "email", url: "hello@chloemoreau.design", label: "Direct Project Inquiries" },
      { type: "calendly", url: "https://cal.com/chloe-design/fit-check", label: "20-min Discovery & Scope Chat" },
    ],
  },
  "template-34": {
    full_name: "Sophia Carter",
    designation: "Marketing Consultant",
    bio: "Helping brands grow through strategy, creativity and meaningful connections.",
    location: "New York, USA",
    website: "www.sophiacarter.com",
    work_email: "sophia.carter@gmail.com",
    phone_country_code: "+1",
    phone_number: "415 987 6543",
    social_links: [
      { type: "linkedin", url: "https://linkedin.com" },
      { type: "facebook", url: "https://facebook.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "twitter", url: "https://x.com" },
      { type: "youtube", url: "https://youtube.com" },
      { type: "dribbble", url: "https://dribbble.com" },
      { type: "project", url: "https://example.com", label: "My Portfolio" },
      { type: "link", url: "https://example.com", label: "About Me" },
      { type: "website", url: "https://example.com", label: "Services" },
    ],
  },
  "template-35": {
    full_name: "Jhon Davidson",
    designation: "Snr, UI UX Designer",
    company_name: "Ingoude Company",
    card_title: "842KX8",
    work_email: "hello@reallygreatsite.com",
    phone_number: "+123 456 7890",
    phone_country_code: "",
    website: "www.reallygreatsite.com",
    location: "New York, USA",
    avatar_url: JHON_COVER,
    social_links: [
      { type: "hours", url: "Mon – Sat, 9:00 AM – 6:00 PM" },
      { type: "whatsapp", url: "https://wa.me/1" },
      { type: "linkedin", url: "https://linkedin.com" },
      { type: "instagram", url: "https://instagram.com" },
      { type: "twitter", url: "https://x.com" },
      { type: "facebook", url: "https://facebook.com" },
      { type: "youtube", url: "https://youtube.com" },
      { type: "website", url: "https://reallygreatsite.com" },
    ],
  },
  "template-36": {
    full_name: "Olivia Wilson",
    designation: "Assistant Manager",
    company_name: "Ingoude Company",
    work_email: "hello@reallygreatsite.com",
    phone_number: "+123-456-7890",
    phone_country_code: "",
    location: "New York, USA",
    avatar_url: OLIVIA_COVER,
    social_links: [
      { type: "linkedin", url: "https://linkedin.com", label: "Resume" },
      { type: "calendly", url: "https://calendly.com", label: "Resume" },
      { type: "facebook", url: "https://facebook.com", label: "Resume" },
      { type: "whatsapp", url: "https://wa.me/1", label: "Resume" },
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

function projects(form: BusinessCard) {
  return (form.social_links || []).filter(
    (row) => String(row.type || "").toLowerCase() === "project" && row.url?.trim(),
  );
}

function photoSrc(form: BusinessCard) {
  return (form.card_avatar_url || form.avatar_url || "").trim();
}

function CoverPhoto({
  src,
  name,
  className,
}: {
  src: string;
  name: string;
  className?: string;
}) {
  if (src) {
    return <img src={src} alt="" className={cn("h-full w-full object-cover", className)} />;
  }
  return (
    <div className={cn("flex h-full w-full items-center justify-center bg-[#2a2a2a]", className)}>
      <CardTemplateAvatar avatarUrl="" displayName={name} sizePx={88} />
    </div>
  );
}

function shade(hex: string, toward: string, amount: number) {
  const parse = (value: string) => {
    const h = value.replace("#", "");
    const n = parseInt(h.length === 6 ? h : "000000", 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  };
  const A = parse(hex);
  const B = parse(toward);
  const channel = (from: number, to: number) =>
    Math.max(0, Math.min(255, Math.round(from + (to - from) * amount)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(A.r, B.r)}${channel(A.g, B.g)}${channel(A.b, B.b)}`;
}

function bannerSrc(form: BusinessCard, fallback = "") {
  return (form.banner_image_url || "").trim() || fallback;
}

function ActionPair({
  accent,
  onSaveContact,
  onLeadCapture,
  saveClass,
  connectClass,
  saveStyle,
  saveLabel = "SAVE CONTACT",
  connectLabel = "CONNECT",
}: {
  accent: string;
  onSaveContact?: () => void;
  onLeadCapture?: () => void;
  saveClass: string;
  connectClass: string;
  saveStyle?: CSSProperties;
  saveLabel?: string;
  connectLabel?: string;
}) {
  return (
    <div className="flex w-full gap-3">
      <button type="button" onClick={onSaveContact} className={cn("flex h-12 flex-1 items-center justify-center gap-2 rounded-md text-sm font-medium", saveClass)} style={saveStyle}>
        <Contact className="h-4 w-4" />
        {saveLabel}
      </button>
      <button type="button" onClick={onLeadCapture} className={cn("flex h-12 flex-1 items-center justify-center gap-2 rounded-md text-sm font-medium", connectClass)} style={{ background: accent, color: inkOn(accent) }}>
        <Calendar className="h-4 w-4" />
        {connectLabel}
      </button>
    </div>
  );
}

function CircleActions({
  form,
  light,
}: {
  form: BusinessCard;
  light?: boolean;
}) {
  const preferred = ["whatsapp", "phone", "calendly", "website"];
  const rows = iconSocials(form);
  const picked = preferred
    .map((type) => rows.find((row) => row.type.toLowerCase() === type))
    .filter(Boolean) as typeof rows;
  const items = (picked.length ? picked : rows).slice(0, 4);
  const tones = ["bg-[#0d941b]", "bg-[#1d4ed8]", "bg-[#00c0e8]", "bg-[#ff5214]"];
  const labels: Record<string, string> = {
    whatsapp: "WhatsApp",
    phone: "Phone",
    calendly: "Book Now",
    website: "Portfolio",
  };
  return (
    <div className="flex w-full justify-between">
      {items.map((row, index) => {
        const type = row.type.toLowerCase();
        return (
          <a key={`${type}-${index}`} href={siteHref(row.url)} className="flex w-[72px] flex-col items-center gap-2">
            <span className={cn("flex h-16 w-16 items-center justify-center rounded-full text-white", tones[index % tones.length])}>
              <SocialLinkIcon type={type} className="h-7 w-7" />
            </span>
            <span className={cn("text-sm", light ? "text-black" : "text-white")}>
              {labels[type] || row.label || type}
            </span>
          </a>
        );
      })}
    </div>
  );
}

function BrandRow({ form, tileClass, tileStyle }: { form: BusinessCard; tileClass: string; tileStyle?: CSSProperties }) {
  const order = ["instagram", "youtube", "facebook", "behance"];
  const rows = iconSocials(form);
  const picked = [
    ...order.map((type) => rows.find((row) => row.type.toLowerCase() === type)).filter(Boolean),
    ...rows.filter((row) => !order.includes(row.type.toLowerCase())),
  ].slice(0, 5) as typeof rows;
  const brandColor: Record<string, string> = {
    instagram: "text-[#E1306C]",
    youtube: "text-[#FF0000]",
    facebook: "text-[#1877F2]",
    behance: "text-black",
  };
  return (
    <div className="flex w-full gap-2">
      {picked.map((row, index) => {
        const type = row.type.toLowerCase();
        return (
          <a key={`${type}-${index}`} href={siteHref(row.url)} className={cn("flex h-16 min-w-0 flex-1 items-center justify-center rounded-[9px]", tileClass, brandColor[type])} style={tileStyle}>
            <SocialLinkIcon type={type} className="h-7 w-7" />
          </a>
        );
      })}
    </div>
  );
}

function ContactStack({
  form,
  rowClass,
  iconClass,
  iconStyle,
  rowStyle,
}: {
  form: BusinessCard;
  rowClass: string;
  iconClass: string;
  iconStyle?: CSSProperties;
  rowStyle?: CSSProperties;
}) {
  const rows = [
    { icon: <AtSign className="h-5 w-5" />, value: linkText(form, form.work_email), href: "" },
    { icon: <Phone className="h-5 w-5" />, value: linkText(form, phoneLine(form)), href: "" },
    { icon: <Globe className="h-5 w-5" />, value: linkText(form, form.website, siteLabel), href: siteHref(form.website) },
    { icon: <MapPin className="h-5 w-5" />, value: linkText(form, (form.location || form.address || "").trim()), href: "" },
  ].filter((row) => row.value);
  return (
    <div className="flex w-full flex-col gap-3">
      {rows.map((row) => {
        const body = (
          <>
            <span className="flex min-w-0 items-center gap-3">
              <span className={iconClass} style={iconStyle}>{row.icon}</span>
              <span className="truncate text-sm">{row.value}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 opacity-70" />
          </>
        );
        const className = cn("flex h-12 items-center justify-between rounded-lg px-4", rowClass);
        return row.href ? (
          <a key={row.value} href={row.href} className={className} style={rowStyle}>{body}</a>
        ) : (
          <div key={row.value} className={className} style={rowStyle}>{body}</div>
        );
      })}
    </div>
  );
}

function QrBlock({
  form,
  qrValue,
  colors,
  hide,
  title,
  subtitle,
  titleClass,
}: {
  form: BusinessCard;
  qrValue: string;
  colors: TemplateProps["colors"];
  hide?: boolean;
  title: string;
  subtitle: string;
  titleClass: string;
}) {
  if (hide || !(qrValue || "").trim()) return null;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      {title ? (
        <div className="text-center">
          <p className={cn("text-xl font-semibold", titleClass)}>{title}</p>
          {subtitle ? <p className="mt-1 text-sm text-[#9c968c]">{subtitle}</p> : null}
        </div>
      ) : null}
      <div className="rounded-2xl border border-[#8e8585] bg-white/80 p-3">
        <CardQr value={qrValue} form={form} colors={colors || DEFAULT_COLORS} size={180} />
      </div>
    </div>
  );
}

function StudioProfile({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  tone,
}: TemplateProps & { tone: "dark" | "light" }) {
  const dark = tone === "dark";
  const accent = colors.primary || "#fac607";
  const designed = dark ? "#110a06" : "#f6f1e8";
  const shell = shellBackground(colors, designed);
  const customBg = hasCustomShell(colors, designed);
  const panel = customBg ? shade(colors.background || colors.waveStart || designed, "#000000", 0.28) : undefined;
  const panelInk = panel ? inkOn(panel) : undefined;
  const panelStyle = panel ? { background: panel, color: panelInk } : undefined;
  const name = form.full_name?.trim() || "Your name";
  const tags = splitTags(socialValue(form, "department"));
  const hero = bannerSrc(form, HERO);
  return (
    <div className={cn(poppins.className, "w-[380px] overflow-hidden rounded-2xl", dark ? "bg-[#110a06] text-white" : "border border-[#d9d0c3] bg-[#f6f1e8] text-[#201b16]")} style={{ background: shell, color: customBg ? inkOn(colors.background || colors.waveStart || designed) : undefined }}>
      <div className="relative h-[250px]">
        <img src={hero} alt="" className="absolute inset-0 h-[220px] w-full object-cover" />
        <div className={cn("absolute inset-x-[-6%] bottom-0 h-[92px] rounded-[50%]", dark ? "bg-[#110a06]" : "bg-[#f6f1e8]")} style={{ background: shellFlat(colors, designed) }} />
        <div className="absolute left-1/2 top-[118px] -translate-x-1/2 rounded-full bg-white p-1 shadow-md">
          <CardTemplateAvatar avatarUrl={photoSrc(form) || PORTRAIT} displayName={name} sizePx={118} className="rounded-full" />
        </div>
      </div>
      <div className="flex flex-col items-center gap-6 px-4 pb-6">
        <div className="text-center">
          <p className="text-2xl font-semibold">{name}</p>
          <p className={cn("mt-1 text-lg", dark ? "text-[#b4b4b4]" : "text-[#6d645b]")}>{form.designation}</p>
          <p className={cn("mt-1 text-[13px] font-semibold", dark ? "text-[#b4b4b4]" : "text-[#6d645b]")}>{form.company_name}</p>
        </div>
        {tags.length ? (
          <p className={cn("w-full truncate text-center text-xs uppercase tracking-wide", dark ? "text-[#b4b4b4]" : "text-[#6d645b]")}>
            {tags.join("  •  ")}
          </p>
        ) : null}
        <ActionPair
          accent={accent}
          onSaveContact={onSaveContact}
          onLeadCapture={onLeadCapture}
          saveClass={dark ? "bg-[#5c5c5c] text-[#eee]" : "border border-[#d9d0c3] bg-[#fffdf8] text-[#201b16]"}
          saveStyle={panelStyle}
          connectLabel={buttonLabel(form, "CONNECT")}
        />
        <CircleActions form={form} light={!dark} />
        <ContactStack
          form={form}
          rowClass={dark ? "bg-[#444] text-[#d5d5d5]" : "border border-[#d9d0c3] bg-[#fffdf8] text-[#201b16] shadow-sm"}
          iconClass={dark ? "text-[#d5d5d5]" : "text-[#6d645b]"}
          rowStyle={panelStyle}
        />
        <BrandRow form={form} tileClass={dark ? "bg-[#504c4a]" : "border border-[#cbc0ae] bg-white"} tileStyle={panel ? { background: panel } : undefined} />
        <QrBlock
          form={form}
          qrValue={qrValue}
          colors={colors}
          hide={hideQr || suppressCardQr}
          title={fieldCaption(form, "headline", "Current Event photos")}
          subtitle={fieldCaption(form, "event", "Scan To View & Download photos")}
          titleClass={dark ? "text-[#eee]" : "text-[#6f4700]"}
        />
        <button type="button" className="h-12 w-full rounded-full text-sm font-medium" style={{ background: accent, color: inkOn(accent) }}>
          {buttonLabel(form, "SHARE THIS CARD")}
        </button>
      </div>
    </div>
  );
}

export function Template27(props: TemplateProps) {
  return <StudioProfile {...props} tone="dark" />;
}

export function Template28(props: TemplateProps) {
  return <StudioProfile {...props} tone="light" />;
}

export function Template29({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const accent = colors.primary || "#fac607";
  const shell = shellBackground(colors, "#2a2a2a");
  const name = form.full_name?.trim() || "Your name";
  const socials = iconSocials(form).slice(0, 4);
  return (
    <div className={cn(poppins.className, "w-[380px] bg-[#2a2a2a] px-4 py-6 text-white")} style={{ background: shell, color: hasCustomShell(colors, "#2a2a2a") ? inkOn(colors.background || colors.waveStart || "#2a2a2a") : undefined }}>
      <CompanyLogoMark logo={form.company_logo} website={form.website} base={hasCustomShell(colors, "#2a2a2a") ? shellFlat(colors, "#2a2a2a") : "#2a2a2a"} plate className="mb-5">
        <div className="mb-5 flex items-center gap-2">
          <span className="text-lg" style={{ color: accent }}>Y</span>
          <span className="text-sm font-semibold leading-tight">
            {form.card_title || form.company_name || ""}
          </span>
        </div>
      </CompanyLogoMark>
      <div className="overflow-hidden rounded-2xl bg-[#3a3a3a]">
        <div className="flex">
          <div className="h-[190px] w-[148px] shrink-0 bg-[#4a4a4a]">
            <CoverPhoto src={photoSrc(form)} name={name} />
          </div>
          <div className="flex flex-1 flex-col justify-center px-4">
            <p className="text-[22px] font-semibold leading-tight">{name}</p>
            <p className="mt-2 text-sm text-white/80">{form.designation}</p>
            <p className="mt-2 text-sm text-white/70">{form.company_name}</p>
            <p className="mt-1 text-sm text-white/70">{form.location}</p>
          </div>
        </div>
      </div>
      <div className="mt-5 flex justify-center">
        {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
          <CardQr value={qrValue} form={form} colors={colors} size={96} />
        ) : null}
      </div>
      <div className="mt-5 flex gap-3">
        <button type="button" onClick={onSaveContact} className="h-10 flex-1 rounded-full bg-[#5a5a5a] text-xs font-medium">
          {saveContactLabel(form, "Save contact")}
        </button>
        {showConnectAction(form, requireCardActions, true) ? (
        <button type="button" onClick={onLeadCapture} className="h-10 flex-1 rounded-full text-xs font-semibold" style={{ background: accent, color: inkOn(accent) }}>
          {connectButtonLabel(form, "Connect")}
        </button>
        ) : null}
      </div>
      <div className="mt-5 flex justify-center gap-4">
        {socials.map((row) => (
          <a key={row.type} href={siteHref(row.url)} className="flex h-14 w-14 items-center justify-center rounded-full bg-[#3f3f3f] text-xl">
            <SocialLinkIcon type={row.type} className="h-6 w-6" />
          </a>
        ))}
      </div>
      <div className="mt-5">
        <ContactStack form={form} rowClass="bg-[#3a3a3a] text-[#e8e8e8]" iconClass="text-[#fac607]" />
      </div>
    </div>
  );
}

const PROFILE_CHIPS = [
  { type: "linkedin", label: "Linked In", border: "#226de9", circle: "#095de6" },
  {
    type: "instagram",
    label: "Instagram",
    border: "#c474fa",
    circle: "linear-gradient(164deg, #c474fa 6%, #ff1af4 10%, #f97959 39%, #fac607 70%, #fb7d7d 89%)",
  },
  { type: "behance", label: "Behance", border: "#000000", circle: "#000000" },
] as const;

const PROJECT_TONES = ["#095de6", "linear-gradient(164deg, #c474fa 6%, #f97959 40%, #fac607 78%)", "#111111"];

export function Template30({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const custom = hasCustomShell(colors, "#ffffff");
  const primary = (colors.primary || "#7b5cff").trim();
  const themed = primary.toLowerCase() !== "#7b5cff";
  const saveFill = themed
    ? `linear-gradient(90deg, ${primary} 0%, ${mixHex(primary, "#ffffff", 0.28)} 100%)`
    : "linear-gradient(90deg, #6d5efc 0%, #a855f7 34%, #f472b6 68%, #fb923c 100%)";
  const shareFill = themed ? primary : "#fac607";
  const wash = custom
    ? paintBackground(colors, "#ffffff", "flat") || shellFlat(colors, "#ffffff")
    : "linear-gradient(115deg, #ffb15c 0%, #ffd29a 24%, #f6b4e6 52%, #c4b0ff 74%, #93b4ff 100%)";
  const name = form.full_name?.trim() || "Your name";
  const photo = photoSrc(form) || bannerSrc(form);
  const works = projects(form).slice(0, 3);
  const links = iconSocials(form);
  const chips = links.slice(0, 3);
  const bottomIcons = links.slice(0, 4);
  const moreIcons = links.length > bottomIcons.length;
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden rounded-2xl bg-[#fbfcfb] text-[#201b16]")}>
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px]"
        style={{
          background: wash,
          maskImage: "linear-gradient(to bottom, #000 0%, #000 42%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 42%, transparent 100%)",
        }}
      />
      <CompanyLogoMark logo={form.company_logo} website={form.website} base="#ffffff" className="absolute left-4 top-3 z-10" />
      <div className="relative flex flex-col items-center px-3 pb-5 pt-14">
        <div className="h-[202px] w-[176px] overflow-hidden rounded-[20px] border-[3px] border-white bg-white shadow-sm">
          <CoverPhoto src={photo} name={name} className="object-[center_28%]" />
        </div>
        <p className="mt-4 text-2xl font-semibold text-black">{name}</p>
        <p className="text-xs text-black/60">{roleWithCompany(form)}</p>
        {form.bio ? (
          <div className="mt-4 w-full rounded-xl border border-[#e2e8f0]/70 bg-white px-4 py-3 shadow-sm">
            <p className="text-[12.5px] font-bold text-[#475569]">{fieldCaption(form, "headline", "About Me")}</p>
            <p className="mt-2 text-[12.5px] leading-5 text-[#475569]">{form.bio}</p>
          </div>
        ) : null}
        <button
          type="button"
          onClick={onSaveContact}
          className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold"
          style={{ background: saveFill, color: inkOn(themed ? primary : "#6d5efc") }}
        >
          <Contact className="h-4 w-4" />
          {saveContactLabel(form, "Save Contact to Phone")}
        </button>
        {chips.length ? (
          <div className="mt-4 w-full rounded-xl border border-[#e2e8f0]/70 bg-white px-4 py-3 shadow-sm">
            <p className="text-[12.5px] font-bold text-[#475569]">{fieldCaption(form, "social", "Social Links")}</p>
            <div className="mt-3 flex gap-2">
              {chips.map((row) => {
                const type = row.type.toLowerCase();
                const chip = PROFILE_CHIPS.find((item) => item.type === type);
                const border = chip?.border || "#d9d0c3";
                const circle = chip?.circle || "#201b16";
                return (
                  <a key={`${type}-${row.url}`} href={siteHref(row.url)} className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border py-0.5 pr-2" style={{ borderColor: border }}>
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: circle }}>
                      <SocialLinkIcon type={type} className="h-4 w-4" />
                    </span>
                    <span className="truncate text-xs font-bold text-[#475569]">{row.label || chip?.label || type}</span>
                  </a>
                );
              })}
            </div>
          </div>
        ) : null}
        <div className="mt-3 w-full rounded-xl border border-[#e2e8f0]/70 bg-white px-4 py-3 shadow-sm">
          <p className="text-[12.5px] font-bold text-[#475569]">{fieldCaption(form, "phone", "Contact Now")}</p>
          <div className="mt-3">
            <ContactStack form={form} rowClass="rounded-lg border border-[#d9d0c3] bg-[#fffdf8] text-[#201b16] shadow-sm" iconClass="text-[#201b16]" />
          </div>
        </div>
        {works.length ? (
          <div className="mt-3 w-full rounded-xl border border-[#e2e8f0]/70 bg-white px-4 py-3 shadow-sm">
            <p className="text-[12.5px] font-bold text-[#475569]">{(form.social_links || []).find((row) => String(row.type || "").toLowerCase() === "department")?.label || "Recent Projects"}</p>
            <div className="mt-3 flex flex-col gap-3">
              {works.map((row, index) => (
                <a key={`${row.label}-${index}`} href={siteHref(row.url)} className="flex items-center gap-3 rounded-xl border border-[#dcdcdc] p-2">
                  <span className="flex size-[72px] shrink-0 items-center justify-center rounded-lg text-white" style={{ background: PROJECT_TONES[index % PROJECT_TONES.length] }}>
                    <SocialLinkIcon type={PROFILE_CHIPS[index % PROFILE_CHIPS.length].type} className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold text-[#475569]">{row.label || "Project"}</span>
                    <span className="text-[10px] leading-3 text-[#475569]">{fieldCaption(form, "event", "Project")}</span>
                  </span>
                </a>
              ))}
            </div>
          </div>
        ) : null}
        {bottomIcons.length ? (
          <div className="mt-4 flex w-full justify-start gap-3">
            {bottomIcons.map((row) => {
              const type = row.type.toLowerCase();
              const brand = type === "instagram" ? "#E1306C" : type === "youtube" ? "#FF0000" : type === "facebook" ? "#1877F2" : "#111111";
              return (
                <a key={`${type}-${row.url}`} href={siteHref(row.url)}>
                  <span className="flex size-16 items-center justify-center rounded-[9px] border border-[#cbc0ae] bg-white" style={{ color: brand }}>
                    <SocialLinkIcon type={type} className="h-8 w-8" />
                  </span>
                </a>
              );
            })}
            {moreIcons ? (
              <span className="flex size-16 items-center justify-center rounded-[9px] border border-[#cbc0ae] bg-white text-[#111111]">
                <MoreHorizontal className="h-8 w-8" />
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="mt-5">
          <QrBlock form={form} qrValue={qrValue} colors={colors} hide={hideQr || suppressCardQr} title="" subtitle="" titleClass="" />
        </div>
        {showConnectAction(form, requireCardActions, true) ? (
        <button type="button" onClick={onLeadCapture} className="mt-4 h-12 w-full rounded-full text-sm font-medium" style={{ background: shareFill, color: inkOn(shareFill) }}>
          {connectButtonLabel(form, "SHARE THIS CARD")}
        </button>
        ) : null}
      </div>
    </div>
  );
}

const VISUAL_SOCIALS = [
  { type: "linkedin", label: "LinkedIn" },
  { type: "instagram", label: "Instagram" },
  { type: "behance", label: "Behance" },
  { type: "dribbble", label: "Dribbble" },
  { type: "website", label: "Website" },
] as const;

export function Template31({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const shell = shellBackground(colors, "#fffdf8");
  const custom = hasCustomShell(colors, "#fffdf8");
  const flat = custom ? shellFlat(colors, "#fffdf8") : "#fdcb35";
  const wash = custom
    ? paintBackground(colors, "#fffdf8", "banner") || flat
    : "linear-gradient(270deg, #fdcb35 0%, #f2e058 100%)";
  const corner = custom ? mixHex(flat, "#ffffff", 0.62) : "#f9ecc4";
  const ink = inkOn(flat);
  const name = form.full_name?.trim() || "Your name";
  const photo = photoSrc(form) || bannerSrc(form);
  const socialRows = iconSocials(form);
  const links =
    form.website?.trim() && !socialRows.some((row) => row.type.toLowerCase() === "website")
      ? [{ type: "website", url: form.website.trim(), label: "Website" }, ...socialRows]
      : socialRows;
  const phone = phoneLine(form);
  return (
    <div
      className={cn(poppins.className, "relative w-[380px] overflow-hidden rounded-[36px] border border-[#e9e4dc] bg-[#faf8f5] px-5 pb-5 pt-4 text-[#16191e]")}
      style={custom ? { background: shell, color: inkOn(colors.background || colors.waveStart || "#fffdf8") } : undefined}
    >
      <div className="absolute right-0 top-0 h-[92px] w-[88px] rounded-bl-[40px]" style={{ background: corner }} />
      <CompanyLogoMark logo={form.company_logo} website={form.website} base={flat} className="relative">
        <span className="relative truncate text-sm font-semibold">{form.company_name || ""}</span>
      </CompanyLogoMark>
      <div className="relative mt-4 flex items-start gap-2">
        <div className="min-w-0 flex-1 pt-1">
          <p className="text-[15px] text-[#7e7b78]">{fieldCaption(form, "designation", "Hello, I'm")}</p>
          <p className="text-[32px] font-extrabold leading-none tracking-tight">{name}</p>
          <p className="mt-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#7e7b78]">{form.designation}</p>
          {form.company_name ? <p className="text-sm font-extrabold">at {form.company_name}</p> : null}
          <div className="mt-2 h-[3px] w-9 rounded-full" style={{ background: flat }} />
          {form.bio ? <p className="mt-3 max-w-[190px] text-sm font-medium leading-5 text-[#4b4844]">{form.bio}</p> : null}
        </div>
        <div className="relative mt-1 shrink-0">
          <div className="h-[168px] w-[132px] overflow-hidden rounded-b-[48px] rounded-t-[80px] p-[3px]" style={{ background: flat }}>
            <div className="h-full w-full overflow-hidden rounded-b-[45px] rounded-t-[76px] bg-[#16191e]">
              <CoverPhoto src={photo} name={name} className="object-[center_18%]" />
            </div>
          </div>
          <span className="absolute -left-2 bottom-12 flex size-8 items-center justify-center rounded-full bg-white shadow" style={{ color: flat }}>
            <Sparkles className="h-4 w-4" />
          </span>
        </div>
      </div>
      <div className="mt-5 flex gap-3">
        <a
          href={form.work_email?.trim() ? `mailto:${form.work_email.trim()}` : undefined}
          className="flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#16191e] text-[15px] font-bold text-white"
        >
          <Send className="h-4 w-4 -rotate-12" />
          {buttonLabel(form, "Message")}
        </a>
        <a
          href={phoneLine(form) ? `tel:${phoneLine(form).replace(/\s+/g, "")}` : undefined}
          title={phoneLine(form) || undefined}
          className="flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-bold"
          style={{ background: wash, color: ink }}
        >
          <Phone className="h-4 w-4" />
          {fieldCaption(form, "phone", "Call")}
        </a>
      </div>
      {form.work_email?.trim() || form.location?.trim() ? (
      <div className="mt-4 flex items-center rounded-3xl bg-[#f4efe6] p-3">
        {form.work_email?.trim() ? (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#fffdf9]">
            <Mail className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] font-bold text-[#7e7b78]">{fieldCaption(form, "email", "Email")}</span>
            <span className="block truncate text-[11px] font-semibold">{linkText(form, form.work_email)}</span>
          </span>
        </div>
        ) : null}
        {form.location?.trim() ? (
        <div className="flex shrink-0 items-center gap-2 border-l border-[#d6d3d1]/60 pl-3">
          <span className="flex size-9 items-center justify-center rounded-full" style={{ background: mixHex(flat, "#ffffff", 0.72) }}>
            <MapPin className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-[10px] font-bold text-[#7e7b78]">{fieldCaption(form, "location", "Location")}</span>
            <span className="block text-[11px] font-semibold">{form.location}</span>
          </span>
        </div>
        ) : null}
      </div>
      ) : null}
      {links.length ? (
      <div className="mt-4 flex justify-start gap-1.5">
        {links.slice(0, 5).map((row) => {
          const type = row.type.toLowerCase();
          const preset = VISUAL_SOCIALS.find((item) => item.type === type);
          return (
            <a key={`${type}-${row.url}`} href={siteHref(row.url)}>
            <span className="flex w-[64px] flex-col items-center rounded-2xl bg-[#f4efe6] px-1 pb-2 pt-2.5">
              <span
                className={cn(
                  "flex size-11 items-center justify-center rounded-lg text-sm font-extrabold text-white",
                  type === "linkedin" && "bg-[#0077b5]",
                  type === "behance" && "bg-black",
                  type === "dribbble" && "bg-[#ea4c89]",
                  type === "website" && "bg-[#d8d4cc] text-[#16191e]",
                  !preset && "bg-[#16191e]",
                )}
                style={type === "instagram" ? { backgroundImage: "linear-gradient(45deg, #fa7e1e 0%, #d62976 50%, #4f5bd5 100%)" } : undefined}
              >
                {type === "linkedin" ? "in" : type === "behance" ? "Bē" : type === "website" ? <Link2 className="h-5 w-5 -rotate-45" /> : <SocialLinkIcon type={type} className="h-5 w-5" />}
              </span>
              <span className="mt-1.5 max-w-full truncate text-[10px] font-bold tracking-tight">{row.label || preset?.label || type}</span>
            </span>
            </a>
          );
        })}
      </div>
      ) : null}
      {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
        <div className="mt-5 flex justify-center">
          <CardQr value={qrValue} form={form} colors={colors} size={96} />
        </div>
      ) : null}
      <div className="mt-5 flex min-h-[132px] items-center justify-between rounded-2xl p-5" style={{ background: wash, color: ink }}>
        <div>
          {fieldCaption(form, "headline", form.bio || "") ? (
          <p className="text-[22px] font-extrabold leading-tight tracking-tight">
            {fieldCaption(form, "headline", form.bio || "")}
          </p>
          ) : null}
          <div className="mt-3 h-px w-28" style={{ background: ink }} />
        </div>
        <div className="flex w-[148px] flex-col gap-2.5">
          {showConnectAction(form, requireCardActions, true) ? (
          <button type="button" onClick={onLeadCapture} className="rounded-full border px-3 py-2 text-sm font-medium" style={{ borderColor: ink, color: ink }}>
            {connectButtonLabel(form, "Book a meeting")}
          </button>
          ) : null}
          <button
            type="button"
            onClick={onSaveContact}
            className="rounded-full px-3 py-2 text-sm font-medium"
            style={{
              background: custom
                ? `linear-gradient(90deg, ${mixHex(flat, "#000000", 0.38)} 0%, ${mixHex(flat, "#000000", 0.2)} 100%)`
                : "linear-gradient(90deg, #af8607 0%, #bb7718 100%)",
              color: "#fefefe",
            }}
          >
            {saveContactLabel(form, "Save contact")}
          </button>
        </div>
      </div>
    </div>
  );
}

const ARCH_COOL = "linear-gradient(224deg, #137bee 14%, #51edad 100%)";
const ARCH_WARM = "linear-gradient(180deg, #f86620 4%, #f881d7 118%)";

function archImage(tone: "cool" | "warm", arch1?: string, arch2?: string) {
  const first = (arch1 || "").trim();
  const second = (arch2 || "").trim();
  if (!first && !second) return tone === "cool" ? ARCH_COOL : ARCH_WARM;
  const color = tone === "cool" ? first || "#137bee" : second || "#f86620";
  const fade = mixHex(color, "#ffffff", 0.38);
  return tone === "cool"
    ? `linear-gradient(224deg, ${color} 0%, ${fade} 100%)`
    : `linear-gradient(180deg, ${color} 0%, ${fade} 100%)`;
}

function MosaicArch({
  tone,
  flip,
  spin,
  from,
  to,
  style,
}: {
  tone: "cool" | "warm";
  flip?: boolean;
  spin?: boolean;
  from?: string;
  to?: string;
  style: CSSProperties;
}) {
  const transform = [flip ? "scaleY(-1)" : "", spin ? "rotate(180deg)" : ""].filter(Boolean).join(" ");
  return (
    <span
      className="absolute block rounded-t-[999px]"
      style={{
        ...style,
        backgroundImage: archImage(tone, from, to),
        transform: transform || undefined,
      }}
    />
  );
}

export function Template32({
  form,
  colors = DEFAULT_COLORS,
  onSaveContact,
}: TemplateProps) {
  const custom = hasCustomShell(colors, "#1b1c22");
  const mint = custom ? shellBackground(colors, "#00f1a7") : "#00f1a7";
  const onMint = custom ? inkOn(colors.waveStart || colors.background || "#00f1a7") : "#000000";
  const accent = (colors.primary || "#2ec4b6").trim();
  const themed = accent.toLowerCase() !== "#2ec4b6";
  const circleIcon = themed ? (inkOn(accent) === "#ffffff" ? accent : mixHex(accent, "#111111", 0.5)) : "#0e8f62";
  const circleBg = themed ? mixHex(accent, "#ffffff", 0.78) : "#d6fff2";
  const tileIcon = themed ? (inkOn(accent) === "#ffffff" ? mixHex(accent, "#ffffff", 0.25) : accent) : "";
  const topArch = (colors.mosaicTop || "").trim();
  const topArchEnd = (colors.mosaicTopEnd || "").trim();
  const bottomArch = (colors.mosaicBottom || "").trim();
  const bottomArchEnd = (colors.mosaicBottomEnd || "").trim();
  const name = form.full_name?.trim() || "Your name";
  const photo = photoSrc(form) || bannerSrc(form);
  const whatsapp = iconSocials(form).find((row) => row.type.toLowerCase() === "whatsapp");
  const book = iconSocials(form).find((row) => row.type.toLowerCase() === "calendly");
  const portfolio = iconSocials(form).find((row) => row.type.toLowerCase() === "website");
  const actions = [
    {
      key: "whatsapp",
      label: "WhatsApp",
      href: whatsapp ? siteHref(whatsapp.url) : "",
      icon: <SocialLinkIcon type="whatsapp" className="h-8 w-8" />,
    },
    {
      key: "phone",
      label: "Phone",
      href: "",
      icon: <Phone className="h-8 w-8" />,
    },
    {
      key: "book",
      label: book?.label || "Book Now",
      href: book ? siteHref(book.url) : "",
      icon: <Calendar className="h-8 w-8" />,
    },
    {
      key: "portfolio",
      label: "Portfolio",
      href: portfolio ? siteHref(portfolio.url) : siteHref(form.website),
      icon: <ImageIcon className="h-8 w-8" />,
    },
  ].filter((action) => action.href);
  return (
    <div className={cn(poppins.className, "w-[380px] overflow-hidden rounded-[22px] bg-[#1d1f27] px-3 pb-2.5 pt-[18px] text-white")}>
      <div className="relative h-[469px] overflow-hidden rounded-t-xl" style={{ background: mint }}>
        <MosaicArch tone="cool" from={topArch} to={topArchEnd} style={{ left: 201, top: -1, width: 55, height: 55 }} />
        <MosaicArch tone="warm" from={topArch} to={topArchEnd} flip style={{ left: 256, top: -1, width: 55, height: 55 }} />
        <MosaicArch tone="cool" from={topArch} to={topArchEnd} style={{ left: 311, top: -1, width: 55, height: 55 }} />
        <MosaicArch tone="warm" from={topArch} to={topArchEnd} style={{ left: 201, top: 54, width: 55, height: 55 }} />
        <MosaicArch tone="cool" from={topArch} to={topArchEnd} spin style={{ left: 256, top: 54, width: 55, height: 55 }} />
        <MosaicArch tone="warm" from={topArch} to={topArchEnd} style={{ left: 311, top: 54, width: 55, height: 55 }} />
        <MosaicArch tone="warm" from={bottomArch} to={bottomArchEnd} flip style={{ left: -61, top: 351, width: 59, height: 59 }} />
        <MosaicArch tone="cool" from={bottomArch} to={bottomArchEnd} flip spin style={{ left: -2, top: 351, width: 59, height: 59 }} />
        <MosaicArch tone="warm" from={bottomArch} to={bottomArchEnd} flip style={{ left: 57, top: 351, width: 59, height: 59 }} />
        <MosaicArch tone="cool" from={bottomArch} to={bottomArchEnd} flip style={{ left: -61, top: 410, width: 59, height: 59 }} />
        <MosaicArch tone="warm" from={bottomArch} to={bottomArchEnd} style={{ left: -2, top: 410, width: 59, height: 59 }} />
        <MosaicArch tone="cool" from={bottomArch} to={bottomArchEnd} flip style={{ left: 57, top: 410, width: 59, height: 59 }} />
        <div className="absolute inset-x-0 top-[100px] z-10 h-[251px] overflow-hidden bg-white">
          <CoverPhoto src={photo} name={name} className="object-[center_38%]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[68%] bg-gradient-to-b from-transparent to-[#060606]" />
          <div className="absolute bottom-0 left-0 flex h-[55px] w-[304px] items-center rounded-r-[84px] bg-[#161515] px-3 text-2xl font-medium text-white">
            {name}
          </div>
        </div>
        <div className="absolute left-[152px] top-[373px] z-20 flex w-[189px] flex-col gap-2.5">
          {form.designation?.trim() ? (
          <div
            className="rounded-full border px-3 py-2 text-center text-sm font-medium"
            style={{ borderColor: onMint, color: onMint }}
          >
            {form.designation}
          </div>
          ) : null}
          <button
            type="button"
            onClick={onSaveContact}
            className="rounded-full bg-black/35 px-3 py-2 text-sm font-medium text-[#fefefe]"
          >
            Save Contact
          </button>
        </div>
      </div>
      <div className="mt-6 flex flex-col gap-4">
        <div className="flex justify-between">
          {actions.map((action) => {
            const body = (
              <>
                <span className="flex h-16 w-16 items-center justify-center rounded-full" style={{ background: circleBg, color: circleIcon }}>
                  {action.icon}
                </span>
                <span className="text-sm leading-[18px] text-white">{action.label}</span>
              </>
            );
            return action.href ? (
              <a key={action.key} href={action.href} className="flex w-[72px] flex-col items-center gap-3">
                {body}
              </a>
            ) : (
              <div key={action.key} className="flex w-[72px] flex-col items-center gap-3">
                {body}
              </div>
            );
          })}
        </div>
        <ContactStack
          form={form}
          rowClass="rounded-full bg-[#444] text-[#d5d5d5]"
          iconClass={themed ? "" : "text-[#3dcb9a]"}
          iconStyle={themed ? { color: tileIcon } : undefined}
        />
        {iconSocials(form).length ? (
        <div className="flex w-full justify-start gap-2">
          {iconSocials(form).slice(0, 4).map((row) => {
            const type = row.type.toLowerCase();
            const brand = type === "instagram" ? "#E1306C" : type === "youtube" ? "#FF0000" : type === "facebook" ? "#1877F2" : "#ffffff";
            return (
              <a key={`${type}-${row.url}`} href={siteHref(row.url)}>
                <span className="flex size-16 items-center justify-center rounded-[9px] bg-[#504c4a]" style={{ color: themed ? tileIcon : brand }}>
                  <SocialLinkIcon type={type} className="h-8 w-8" />
                </span>
              </a>
            );
          })}
        </div>
        ) : null}
      </div>
    </div>
  );
}

const FORMA_TAGS = [
  "bg-[#ffe4e6]/70 text-[#be123c]",
  "bg-[#ffedd5]/70 text-[#c2410c]",
  "bg-[#fef3c7]/70 text-[#92400e]",
  "bg-[#e7e5e4]/80 text-[#44403c]",
];

export function Template33({
  form,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
}: TemplateProps) {
  const custom = hasCustomShell(colors, "#fff7f8");
  const shell = shellBackground(colors, "#fff7f8");
  const primary = (colors.primary || "#ff4d8d").trim();
  const themed = primary.toLowerCase() !== "#ff4d8d";
  const hireFill = themed
    ? `linear-gradient(90deg, ${primary} 0%, ${mixHex(primary, "#ffffff", 0.32)} 100%)`
    : "linear-gradient(90deg, #ec4899 0%, #f43f5e 50%, #f97316 100%)";
  const frameFill = themed
    ? `linear-gradient(48deg, ${primary} 0%, ${mixHex(primary, "#ffffff", 0.35)} 100%)`
    : "linear-gradient(48deg, #ec4899 0%, #f43f5e 50%, #fb923c 100%)";
  const name = form.full_name?.trim() || "Your name";
  const photo = photoSrc(form) || bannerSrc(form);
  const tags = splitTags(socialValue(form, "department"));
  const rate = socialValue(form, "accreditations");
  const rateSplit = rate.indexOf(":");
  const links = iconSocials(form).slice(0, 4);
  const phone = phoneLine(form);
  const badge = (form.card_title || "").replace(/\s*✦\s*$/, "").trim();
  return (
    <div
      className={cn(poppins.className, "relative w-[380px] overflow-hidden border border-[#ffe4e6] bg-[#fffbf7] px-6 pb-8 pt-6 text-[#1c1917]")}
      style={custom ? { background: shell } : undefined}
    >
      {custom ? null : (
        <>
          <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-gradient-to-br from-[#f9a8d4]/35 to-[#fed7aa]/40 blur-[32px]" />
          <div className="pointer-events-none absolute -left-20 top-80 size-52 rounded-full bg-gradient-to-br from-[#fecdd3]/30 to-[#fef3c7]/40 blur-[32px]" />
        </>
      )}
      <div className="relative flex flex-col items-center">
        <div className="relative mb-1">
          <div
            className="-rotate-3 rounded-[32px] p-1.5 shadow-[0_20px_25px_-5px_rgba(0,0,0,0.1),0_8px_10px_-6px_rgba(0,0,0,0.1)]"
            style={{ background: frameFill }}
          >
            <div className="size-[108px] overflow-hidden rounded-[27px] border-2 border-white bg-[#ffe4e6]">
              <CoverPhoto src={photo} name={name} className="object-[center_20%]" />
            </div>
          </div>
          {badge ? (
          <span className="absolute -right-12 top-7 rotate-[8deg] rounded-full bg-gradient-to-r from-[#ec4899] to-[#f43f5e] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.5px] text-white shadow-sm">
            {badge} ✦
          </span>
          ) : null}
        </div>
        <div className="mt-4 flex items-center gap-1.5">
          <p className="text-2xl font-extrabold tracking-tight">{name}</p>
          <BadgeCheck className="size-5 fill-[#e11d48] text-white" />
        </div>
        {form.company_name ? (
          <p className="text-xs font-bold uppercase tracking-[0.6px] text-[#e11d48]">{form.company_name}</p>
        ) : null}
        {form.designation ? <p className="text-sm font-medium text-[#57534e]">{form.designation}</p> : null}
        {form.bio ? <p className="mt-2 max-w-[320px] text-center text-xs leading-[19.5px] text-[#57534e]">{form.bio}</p> : null}
        {tags.length ? (
          <div className="mt-4 flex max-w-[320px] flex-wrap justify-center gap-2">
            {tags.map((tag, index) => (
              <span key={tag} className={cn("rounded-lg px-2.5 py-0.5 text-[11px] font-semibold leading-[16.5px]", FORMA_TAGS[index % FORMA_TAGS.length])}>
                {tag}
              </span>
            ))}
          </div>
        ) : null}
        {rate ? (
          <p className="mt-2 rounded-full border border-[#e7e5e4]/70 bg-white/80 px-3 py-0.5 text-center text-[11px] font-medium leading-[16.5px] text-[#78716c]">
            {rateSplit > 0 ? (
              <>
                {rate.slice(0, rateSplit + 1)}{" "}
                <span className="font-semibold text-[#44403c]">{rate.slice(rateSplit + 1).trim()}</span>
              </>
            ) : (
              rate
            )}
          </p>
        ) : null}
        <button
          type="button"
          onClick={onLeadCapture}
          className="mt-4 flex h-[52px] w-full items-center justify-center gap-2 rounded-full text-base font-bold"
          style={{ background: hireFill, color: inkOn(themed ? primary : "#ec4899") }}
        >
          {buttonLabel(form, "Hire Me (Inquire Project)")}
          <ArrowRight className="size-5" />
        </button>
        <div className="mt-3 flex w-full gap-2">
          {phone ? (
          <div className="flex flex-1 cursor-default select-text items-center justify-center gap-1.5 rounded-xl border border-[#e7e5e4]/80 bg-white px-3 py-2 text-xs font-semibold text-[#44403c] shadow-sm">
            <Phone className="size-3.5 text-[#e11d48]" /> Call
          </div>
          ) : null}
          {form.work_email ? (
          <div className="flex flex-1 cursor-default select-text items-center justify-center gap-1.5 rounded-xl border border-[#e7e5e4]/80 bg-white px-3 py-2 text-xs font-semibold text-[#44403c] shadow-sm">
            <Mail className="size-3.5 text-[#f97316]" /> Email
          </div>
          ) : null}
          <button type="button" onClick={onLeadCapture} className="flex items-center justify-center gap-1.5 rounded-xl border border-[#e7e5e4]/80 bg-white px-6 py-2 text-xs font-semibold text-[#44403c] shadow-sm">
            <Share2 className="size-3.5 text-[#e11d48]" /> Share
          </button>
        </div>
        <div className="mt-4 flex w-full flex-col gap-2">
          {links.map((row) => {
            const type = row.type.toLowerCase();
            const href = type === "email" ? "" : siteHref(row.url);
            const content = (
              <>
                <span className="flex min-w-0 items-center gap-3">
                  {type === "behance" ? (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#fb923c] to-[#f59e0b] text-xs font-extrabold text-white shadow-sm">Bē</span>
                  ) : type === "email" ? (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#ffe4e6] bg-[#fff1f2] text-[#f43f5e]">
                      <Mail className="size-4" />
                    </span>
                  ) : type === "calendly" ? (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#fef3c7] bg-[#fffbeb] text-[#d97706]">
                      <Calendar className="size-4" />
                    </span>
                  ) : (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ec4899] to-[#fb7185] text-white shadow-sm">
                      <Globe className="size-4" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold leading-[15px]">{linkText(form, row.url, siteLabel)}</span>
                    {row.label ? <span className="block truncate text-[11px] leading-[16.5px] text-[#78716c]">{row.label}</span> : null}
                  </span>
                </span>
                {type === "email" ? (
                  <span className="shrink-0 rounded-full bg-[#fff1f2] px-2 py-1 text-[8px] font-bold uppercase text-[#f43f5e]">Fast Reply</span>
                ) : type === "website" ? (
                  <ExternalLink className="size-4 shrink-0 text-[#a8a29e]" />
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-[#a8a29e]" />
                )}
              </>
            );
            return href ? (
              <a key={`${type}-${row.url}`} href={href} className="flex items-center justify-between rounded-2xl border border-[#e7e5e4]/80 bg-white/90 p-3 shadow-sm">
                {content}
              </a>
            ) : (
              <div key={`${type}-${row.url}`} className="flex cursor-default select-text items-center justify-between rounded-2xl border border-[#e7e5e4]/80 bg-white/90 p-3 shadow-sm">
                {content}
              </div>
            );
          })}
        </div>
        <div className="mt-4 w-full border-t border-[#ffe4e6]/80 pt-4">
          <button type="button" onClick={onSaveContact} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1c1917] text-xs font-bold text-white shadow-sm">
            <Plus className="size-4" /> Save Contact (.vcf)
          </button>
          <p className="mt-1.5 text-center text-[10px] font-medium text-[#78716c]">
            {[phone, form.location].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
    </div>
  );
}

const CONSULT_SOCIALS = [
  { type: "linkedin", label: "LinkedIn", well: "border-[#dbeafe] bg-[#eff6ff]/70 text-[#2563eb]", mark: "in" },
  { type: "facebook", label: "Facebook", well: "border-[#dbeafe] bg-[#eff6ff]/70 text-[#1877F2]" },
  { type: "instagram", label: "Instagram", well: "border-[#fce7f3] text-[#e1306c]", gradient: "linear-gradient(45deg, #fffbeb 0%, #fff1f2 50%, #faf5ff 100%)" },
  { type: "twitter", label: "X\n(Twitter)", well: "border-[#e4e4e7] bg-[#fafafa] text-[#111111]" },
  { type: "youtube", label: "YouTube", well: "border-[#fee2e2] bg-[#fef2f2]/70 text-[#ef4444]" },
  { type: "dribbble", label: "Dribbble", well: "border-[#fce7f3] bg-[#fdf2f8]/70 text-[#ea4c89]" },
] as const;

const CONSULT_BLURBS: Record<string, string> = {
  "My Portfolio": "Selected works and case studies",
  "About Me": "My journey, skills and experience",
  Services: "How I can help you",
};

export function Template34({
  form,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
}: TemplateProps) {
  const name = form.full_name?.trim() || "Your name";
  const custom = hasCustomShell(colors, "#f4f1ec");
  const shell = shellBackground(colors, "#f4f1ec");
  const flat = shellFlat(colors, "#f4f1ec");
  const ink = custom ? inkOn(flat) : "#111827";
  const muted = custom ? mixHex(ink, flat, 0.38) : "#6b7280";
  const body = custom ? mixHex(ink, flat, 0.22) : "#4b5563";
  const primary = (colors.primary || "#111111").trim();
  const themed = primary.toLowerCase() !== "#111111";
  const photo = photoSrc(form);
  const banner = bannerSrc(form, SOPHIA_BANNER);
  const links = (form.social_links || []).filter((row) => row.label && ["project", "link", "website"].includes(String(row.type).toLowerCase()));
  const socials = iconSocials(form);
  const phone = phoneLine(form);
  const rows = [
    form.work_email ? { icon: <Mail className="size-4" />, value: linkText(form, form.work_email), href: "" } : null,
    phone ? { icon: <Phone className="size-4" />, value: phone, href: "" } : null,
    form.location ? { icon: <MapPin className="size-4" />, value: form.location, href: "" } : null,
  ].filter(Boolean) as Array<{ icon: ReactNode; value: string; href: string }>;
  return (
    <div className={cn(poppins.className, "relative w-[380px] overflow-hidden bg-[#faf9f5]")} style={custom ? { background: shell, color: ink } : undefined}>
      <div className="relative h-[190px]">
        <img src={banner} alt="" className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/10" />
        <span className="absolute right-4 top-4 flex size-9 items-center justify-center rounded-full bg-white/85 shadow-md backdrop-blur-sm">
          <MoreHorizontal className="size-5 text-[#111827]" />
        </span>
      </div>
      <div className="relative -mt-16 px-5 pb-8">
        <div className="rounded-3xl border border-[#f5f5f4] bg-white p-5 text-[#111827] shadow-sm">
          <div className="-mt-14 h-28 w-[112px] overflow-hidden rounded-2xl border-4 border-white bg-[#eee] shadow-md">
            <CoverPhoto src={photo} name={name} className="object-[center_18%]" />
          </div>
          <div className="mt-3 flex items-center gap-1.5">
            <p className="text-xl font-bold tracking-tight">{name}</p>
            <BadgeCheck className="size-5 fill-[#2563eb] text-white" />
          </div>
          {form.designation ? <p className="text-sm font-semibold text-[#6b7280]">{form.designation}</p> : null}
          {form.bio ? <p className="mt-2 text-[13px] leading-[21px] text-[#4b5563]">{form.bio}</p> : null}
          <div className="mt-3 space-y-1.5 text-xs font-medium text-[#4b5563]">
            {form.location ? <p className="flex items-center gap-2"><MapPin className="size-4" />{form.location}</p> : null}
            {form.website ? (
              <a href={siteHref(form.website)} className="flex items-center gap-2">
                <Globe className="size-4" />{linkText(form, form.website, siteLabel)}
              </a>
            ) : null}
          </div>
          <div className="mt-4 flex gap-3">
            <button type="button" onClick={onSaveContact} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#e5e7eb] bg-white text-[13px] font-semibold text-[#1f2937] shadow-sm">
              <Contact className="size-4" />
              {fieldCaption(form, "phone", "Save Contact")}
            </button>
            <button
              type="button"
              onClick={onLeadCapture}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-[13px] font-semibold shadow-sm"
              style={{ background: themed ? primary : "#131518", color: inkOn(themed ? primary : "#131518") }}
            >
              <Calendar className="size-4" />
              {buttonLabel(form, "Book a Meeting")}
            </button>
          </div>
        </div>
        {socials.length ? (
        <>
        <p className="mb-3 mt-6 text-base font-bold tracking-tight" style={{ color: ink }}>{fieldCaption(form, "headline", "Social media")}</p>
        <div className="flex justify-start gap-1">
          {socials.slice(0, 5).map((row) => {
            const type = row.type.toLowerCase();
            const item = CONSULT_SOCIALS.find((entry) => entry.type === type);
            return (
              <a key={`${type}-${row.url}`} href={siteHref(row.url)}>
              <span className="flex w-[52px] flex-col items-center">
                <span
                  className={cn("flex size-12 items-center justify-center rounded-2xl border text-lg font-bold", item?.well || "border-[#e5e7eb] bg-white")}
                  style={item && "gradient" in item && item.gradient ? { background: item.gradient } : undefined}
                >
                  {item && "mark" in item && item.mark ? item.mark : <SocialLinkIcon type={type} className="size-5" />}
                </span>
                <span className="mt-1.5 max-w-full truncate text-center text-[11px] font-medium leading-[16px]" style={{ color: muted }}>{row.label || item?.label || type}</span>
              </span>
              </a>
            );
          })}
        </div>
        </>
        ) : null}
        {links.length ? (
          <>
            <p className="mb-3 mt-6 text-base font-bold tracking-tight" style={{ color: ink }}>{fieldCaption(form, "website", "Links")}</p>
            <div className="flex flex-col gap-2.5">
              {links.map((row, index) => (
                <a key={row.label} href={siteHref(row.url)} className="flex items-center justify-between rounded-2xl bg-[#f5f5f4]/70 p-2.5" style={custom ? { background: mixHex(flat, "#ffffff", 0.82) } : undefined}>
                  <span className="flex min-w-0 items-center gap-3">
                    <img src={SOPHIA_LINKS[index % SOPHIA_LINKS.length]} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold" style={{ color: ink }}>{row.label}</span>
                      <span className="block truncate text-xs" style={{ color: muted }}>{CONSULT_BLURBS[row.label || ""] || linkText(form, row.url, siteLabel)}</span>
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0" style={{ color: muted }} />
                </a>
              ))}
            </div>
          </>
        ) : null}
        {rows.length ? (
          <>
            <p className="mb-3 mt-6 text-base font-bold tracking-tight" style={{ color: ink }}>{fieldCaption(form, "email", "Contact info")}</p>
            <div className="flex flex-col gap-2.5">
              {rows.map((row) => {
                const inner = (
                  <>
                    <span className="flex min-w-0 items-center gap-3">
                      <span style={{ color: body }}>{row.icon}</span>
                      <span className="truncate text-xs font-semibold" style={{ color: ink }}>{row.value}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0" style={{ color: muted }} />
                  </>
                );
                const className = "flex items-center justify-between rounded-2xl bg-[#f5f5f4]/70 px-3.5 py-3.5";
                const style = custom ? { background: mixHex(flat, "#ffffff", 0.82) } : undefined;
                return row.href ? (
                  <a key={row.value} href={row.href} className={className} style={style}>{inner}</a>
                ) : (
                  <div key={row.value} className={className} style={style}>{inner}</div>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

const ID_SOCIALS = ["whatsapp", "linkedin", "instagram", "twitter", "facebook", "youtube", "website"] as const;

export function Template35({
  form,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
}: TemplateProps) {
  const custom = hasCustomShell(colors, "#071426");
  const shell = shellBackground(colors, "#071426");
  const flat = shellFlat(colors, "#071426");
  const onNavy = custom ? inkOn(flat) : "#ffffff";
  const primary = (colors.primary || "#2563eb").trim();
  const buttonInk = inkOn(primary);
  const deep = mixHex(primary, "#000000", 0.18);
  const name = form.full_name?.trim() || "Your name";
  const [first, ...rest] = name.split(" ");
  const last = rest.join(" ");
  const hours = socialValue(form, "hours");
  const photo = photoSrc(form);
  const links = iconSocials(form);
  const rows = [
    { icon: <Phone className="size-4" />, value: linkText(form, phoneLine(form)) },
    { icon: <Mail className="size-4" />, value: linkText(form, form.work_email) },
    { icon: <Globe className="size-4" />, value: linkText(form, form.website, siteLabel) },
    { icon: <MapPin className="size-4" />, value: form.location },
    { icon: <Clock className="size-4" />, value: hours },
  ].filter((row) => row.value);
  const panelText = custom ? onNavy : "#ffffff";
  const panelBackground = custom
    ? shell
    : "repeating-linear-gradient(90deg, transparent 0 16px, rgba(6,182,212,0.08) 16px 17px), #0a192f";
  return (
    <div className={cn(poppins.className, "w-[380px] overflow-hidden rounded-[32px] border border-[#e2e8f0]/80 bg-white text-[#334155]")}>
      <div className="flex min-h-[340px] flex-row items-stretch">
        <div className="relative flex w-[68px] shrink-0 flex-col items-center bg-white pb-0 pt-5">
          <span className="flex gap-1.5">
            <span className="h-6 w-2 -skew-x-[22deg] rounded-full bg-black" />
            <span className="h-6 w-2 -skew-x-[22deg] rounded-full bg-black" />
          </span>
          <CompanyLogoMark logo={form.company_logo} website={form.website} className="mt-8 max-w-[52px]">
            {form.company_name?.trim() ? (
              <span className="mt-8 text-[13px] font-bold tracking-wide text-black [writing-mode:vertical-rl] rotate-180">
                {form.company_name}
              </span>
            ) : (
              <span />
            )}
          </CompanyLogoMark>
          <span className="mt-auto h-[84px] w-full" style={{ background: deep }} />
        </div>
        <div
          className="relative min-w-0 flex-1 overflow-hidden px-4 pb-4 pt-5"
          style={{ background: panelBackground, color: panelText }}
        >
          <p className="text-[30px] leading-none tracking-tight" style={{ color: panelText }}>{first}</p>
          {last ? (
            <p className="bg-gradient-to-r from-[#2dd4bf] to-[#22d3ee] bg-clip-text text-[30px] font-bold leading-none tracking-tight text-transparent">
              {last}
            </p>
          ) : null}
          {form.designation ? <p className="mt-1.5 text-[13px] text-[#cbd5e1]" style={custom ? { color: mixHex(onNavy, flat, 0.35) } : undefined}>{form.designation}</p> : null}
          <div className="mt-3 h-px bg-[#06b6d4]/25" />
          <div className="mt-3 flex items-end gap-2">
            <div className="relative h-[188px] w-[132px] shrink-0 overflow-hidden bg-[#cbd5e1] shadow-md">
              <CoverPhoto src={photo} name={name} className="object-[center_20%]" />
              <span className="absolute right-0 top-0 flex size-8 items-center justify-center bg-[#10b981] text-white shadow-sm">
                <Plus className="size-4" />
              </span>
            </div>
            {form.work_email ? (
              <p className="mb-2 max-h-[150px] text-[10px] tracking-wide text-[#a5f3fc]/80 [writing-mode:vertical-rl] rotate-180">
                {form.work_email}
              </p>
            ) : null}
            <div className="mb-1 ml-auto flex h-[170px] flex-col items-center">
              <div className="w-px flex-1 bg-[#22d3ee]/40" />
              {fieldCaption(form, "department", socialValue(form, "department")) ? (
                <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-[#cffafe]/90 [writing-mode:vertical-rl] rotate-180">
                  {fieldCaption(form, "department", socialValue(form, "department"))}
                </p>
              ) : null}
            </div>
          </div>
          <span className="absolute right-0 top-[46%] h-16 w-3 rounded-l-md" style={{ background: deep }} />
        </div>
      </div>
      {form.card_title?.trim() ? (
        <div className="border-b border-[#f1f5f9] bg-[#f8fafc]/80 px-6 py-3">
          <p className="text-[11px] text-[#64748b]">{fieldCaption(form, "event", "ID Number")}</p>
          <p className="text-[17px] font-bold tracking-tight text-[#0f172a]">{form.card_title}</p>
        </div>
      ) : null}
      <div className="px-6 py-2">
        {rows.map((row, index) => (
          <div key={row.value} className={cn("flex items-center py-2.5", index < rows.length - 1 && "border-b border-[#f1f5f9]")}>
            <span
              className="mr-3.5 flex size-8 items-center justify-center rounded-lg border"
              style={{ borderColor: mixHex(primary, "#ffffff", 0.55), background: mixHex(primary, "#ffffff", 0.88), color: primary }}
            >
              {row.icon}
            </span>
            <span className="text-[13.5px] text-[#334155]">{row.value}</span>
          </div>
        ))}
      </div>
      <div className="flex gap-3 px-6 py-2.5">
        <button type="button" onClick={onLeadCapture} className="flex h-12 flex-1 items-center justify-between rounded-xl px-4 text-[13px]" style={{ backgroundColor: primary, color: buttonInk }}>
          <span className="flex items-center gap-2"><Calendar className="size-4" />{buttonLabel(form, "Book Meeting")}</span>
          <ChevronRight className="size-4" />
        </button>
        <button type="button" onClick={onSaveContact} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border bg-white text-[13px] font-bold" style={{ borderColor: primary, color: primary }}>
          <Download className="size-4" />
          Save Contact
        </button>
      </div>
      {links.length ? (
      <div className="flex justify-start gap-2 px-6 pb-6 pt-2">
        {links.slice(0, 7).map((row) => {
          const type = row.type.toLowerCase();
          return (
            <a key={`${type}-${row.url}`} href={siteHref(row.url)}>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f1f5f9] text-[13px] font-bold text-[#1e293b]">
                {type === "linkedin" ? "in" : <SocialLinkIcon type={type} className="size-4" />}
              </span>
            </a>
          );
        })}
      </div>
      ) : null}
    </div>
  );
}

export function Template36({
  form,
  qrValue,
  colors = DEFAULT_COLORS,
  onSaveContact,
  onLeadCapture,
  hideQr,
  suppressCardQr,
  requireCardActions,
}: TemplateProps) {
  const custom = hasCustomShell(colors, "#f6efe8");
  const shell = shellBackground(colors, "#f6efe8");
  const flat = shellFlat(colors, "#f6efe8");
  const ink = custom ? inkOn(flat) : "#251f1f";
  const muted = custom ? mixHex(ink, flat, 0.42) : "#6d5750";
  const primary = (colors.primary || "#c47a62").trim();
  const themed = primary.toLowerCase() !== "#c47a62";
  const element = custom ? flat : themed ? primary : "#c47a62";
  const accent = themed ? primary : element;
  const blob = `linear-gradient(45deg, ${element} 0%, ${mixHex(element, "#ffffff", 0.42)} 52%, ${mixHex(element, "#000000", 0.18)} 100%)`;
  const cardBase = custom ? mixHex(flat, "#000000", 0.38) : "#171619";
  const cardInk = custom ? inkOn(cardBase) : "#ffffff";
  const name = form.full_name?.trim() || "Your name";
  const [first, ...rest] = name.split(" ");
  const last = rest.join(" ");
  const company = (form.company_name || "").trim();
  const [brand, ...brandRest] = company.split(" ");
  const photo = photoSrc(form);
  const phone = phoneLine(form);
  const links = iconSocials(form);
  const contacts = [
    form.work_email ? { icon: <Mail className="size-3.5" />, value: linkText(form, form.work_email) } : null,
    phone ? { icon: <Phone className="size-3.5" />, value: linkText(form, phone) } : null,
    form.location ? { icon: <MapPin className="size-3.5" />, value: form.location } : null,
    form.website?.trim() ? { icon: <Globe className="size-3.5" />, value: linkText(form, form.website, siteLabel) } : null,
  ].filter(Boolean) as Array<{ icon: ReactNode; value: string }>;
  return (
    <div
      className={cn(poppins.className, "relative w-[380px] overflow-hidden rounded-3xl border border-[#e0a994]/20 bg-[#eee7e3] px-4 pb-5 pt-6")}
      style={custom ? { background: shell, color: ink } : { color: ink }}
    >
      <div className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full opacity-90 blur-[1px]" style={{ background: blob }} />
      <div className="pointer-events-none absolute -right-4 top-8 size-24 rounded-full" style={{ background: `linear-gradient(45deg, ${mixHex(element, "#000000", 0.28)} 0%, ${element} 55%, ${mixHex(element, "#ffffff", 0.35)} 100%)` }} />
      <div className="pointer-events-none absolute left-2 top-[250px] size-20 rounded-full opacity-90" style={{ background: `linear-gradient(45deg, ${mixHex(element, "#000000", 0.22)} 0%, ${mixHex(element, "#ffffff", 0.25)} 55%, ${mixHex(element, "#ffffff", 0.7)} 100%)` }} />
      <CompanyLogoMark logo={form.company_logo} website={form.website} base={custom ? flat : "#eee7e3"} className="relative px-2">
        <div className="relative flex items-center gap-3 px-2">
          <span className="flex gap-1">
            <span className="h-6 w-1.5 -skew-x-[18deg] rounded-full" style={{ background: ink }} />
            <span className="h-6 w-1.5 -skew-x-[18deg] rounded-full" style={{ background: ink }} />
          </span>
          {company ? (
            <p className="text-[19px] font-extrabold leading-[19px] tracking-tight" style={{ color: ink }}>
              {brand}
              {brandRest.length ? (
                <>
                  <br />
                  {brandRest.join(" ")}
                </>
              ) : null}
            </p>
          ) : null}
        </div>
      </CompanyLogoMark>
      {fieldCaption(form, "headline", form.bio || "") ? (
        <p className="relative mt-4 max-w-[72px] whitespace-pre-line px-2 text-[9px] font-bold uppercase leading-[15px] tracking-[0.22em]" style={{ color: muted }}>
          {fieldCaption(form, "headline", form.bio || "")}
        </p>
      ) : null}
      <div className="relative mx-auto mt-3 h-[280px] w-[240px] overflow-hidden rounded-b-[40px] rounded-t-[130px] border-[3px] border-white/60 bg-[#d9cfc8] shadow-xl">
        <CoverPhoto src={photo} name={name} className="object-[center_18%]" />
      </div>
      <div
        className="relative -mt-6 rounded-[32px] border p-5 shadow-xl"
        style={{
          background: custom
            ? `radial-gradient(circle at 85% 20%, ${mixHex(flat, "#ffffff", 0.08)} 0%, ${cardBase} 80%)`
            : "radial-gradient(circle at 85% 20%, #2a2527 0%, #171619 80%)",
          borderColor: mixHex(accent, "#ffffff", 0.25),
          color: cardInk,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[25px] font-black uppercase leading-[25px] tracking-tight">
              {first}
              {last ? (
                <>
                  <br />
                  <span style={{ color: mixHex(accent, cardInk, 0.35) }}>{last}</span>
                </>
              ) : null}
            </p>
            {form.designation ? <p className="mt-1 text-xs tracking-wide" style={{ color: accent }}>{form.designation}</p> : null}
          </div>
          {requireCardActions ? null : (
          <button
            type="button"
            onClick={onLeadCapture}
            className="flex size-11 shrink-0 items-center justify-center rounded-full border"
            style={{ borderColor: mixHex(accent, cardInk, 0.35), color: accent }}
          >
            <ChevronRight className="size-5" />
          </button>
          )}
        </div>
        {!hideQr && !suppressCardQr && (qrValue || "").trim() ? (
          <div className="mt-4 flex justify-center">
            <CardQr value={qrValue} form={form} colors={colors} size={88} />
          </div>
        ) : null}
        {requireCardActions ? (
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={onSaveContact}
              className="h-11 flex-1 rounded-full text-xs font-semibold"
              style={{ background: accent, color: inkOn(accent) }}
            >
              {saveContactLabel(form, "Save contact")}
            </button>
            {showConnectAction(form, requireCardActions) ? (
              <button
                type="button"
                onClick={onLeadCapture}
                className="h-11 flex-1 rounded-full border text-xs font-semibold"
                style={{ borderColor: accent, color: accent }}
              >
                {connectButtonLabel(form)}
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="mt-4 space-y-2">
          {contacts.map((row) => (
            <p key={row.value} className="flex items-center gap-3 text-[11.5px]" style={{ color: mixHex(cardInk, cardBase, 0.28) }}>
              <span
                className="flex size-7 items-center justify-center rounded-full border"
                style={{ borderColor: mixHex(accent, cardInk, 0.35), background: mixHex(accent, cardBase, 0.72), color: accent }}
              >
                {row.icon}
              </span>
              {row.value}
            </p>
          ))}
        </div>
      </div>
      {links.length ? (
        <div className="relative mt-4 flex justify-start gap-2 rounded-[22px] bg-white px-3 py-4 shadow-sm">
          {links.slice(0, 4).map((row) => {
            const type = row.type.toLowerCase();
            return (
              <a key={`${type}-${row.url}`} href={siteHref(row.url)}>
                <span className="flex w-[72px] flex-col items-center rounded-lg border border-white/10 px-2 py-3" style={{ background: custom ? mixHex(flat, "#ffffff", 0.72) : "#e7e0dc" }}>
                  <span className="flex h-[30px] w-8 items-center justify-center rounded-full text-[11px] font-bold" style={{ backgroundColor: accent, color: inkOn(accent) }}>
                    {type === "linkedin" ? "in" : <SocialLinkIcon type={type} className="size-4" />}
                  </span>
                  <span className="mt-1 max-w-full truncate text-[10px] font-medium" style={{ color: accent }}>{row.label || type}</span>
                </span>
              </a>
            );
          })}
        </div>
      ) : null}
      <div className="relative mt-4 flex items-center justify-between px-2">
        <p className="text-[8px] font-bold uppercase tracking-[0.2em]" style={{ color: muted }}>{company}</p>
        <span className="h-6 w-24 rounded-full opacity-90" style={{ background: `linear-gradient(90deg, ${accent} 0%, ${mixHex(accent, "#ffffff", 0.45)} 50%, ${mixHex(accent, "#000000", 0.12)} 100%)` }} />
      </div>
    </div>
  );
}
