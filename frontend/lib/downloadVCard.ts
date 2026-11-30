/**
 * Build vCard 3.0 text and trigger a .vcf download in the browser.
 * Caption rows store a field key in `url` (phone, website, a headline).
 * Those are labels, not links, so they must not become contact URLs.
 */

export type VCardLike = {
  full_name?: string;
  designation?: string;
  company_name?: string;
  work_email?: string;
  phone_country_code?: string;
  phone_number?: string;
  website?: string;
  address?: string;
  location?: string;
  social_links?: Array<{ type?: string; url?: string; label?: string }>;
};

const NON_LINK_TYPES = new Set([
  "caption",
  "hours",
  "department",
  "accreditations",
  "event_date",
  "save_button",
  "phone",
  "email",
  "address",
  "location",
]);

const LINK_LABELS: Record<string, string> = {
  website: "Website",
  link: "Website",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  twitter: "X",
  x: "X",
  facebook: "Facebook",
  youtube: "YouTube",
  github: "GitHub",
  tiktok: "TikTok",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  calendly: "Calendly",
};

function contactUrl(value: string): string | null {
  const raw = value.trim();
  if (!raw || /\s/.test(raw)) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function sameUrl(a: string, b: string) {
  return a.replace(/\/$/, "").toLowerCase() === b.replace(/\/$/, "").toLowerCase();
}

function linkLabel(type: string, label?: string) {
  const custom = (label || "").trim();
  if (custom && custom.length <= 40 && !/\s{2,}/.test(custom)) return custom;
  return LINK_LABELS[type] || "Link";
}

export function buildVCardString(card: VCardLike): string {
  const nameParts = (card.full_name || "").trim().split(/\s+/);
  const lastName = nameParts.length > 1 ? nameParts.pop() || "" : "";
  const firstName = nameParts.join(" ");
  const website = contactUrl(card.website || "");
  const seen = new Set<string>();
  if (website) seen.add(website.replace(/\/$/, "").toLowerCase());

  const socialLines: string[] = [];
  let item = 1;
  for (const link of card.social_links || []) {
    const type = String(link?.type || "").toLowerCase();
    if (!type || NON_LINK_TYPES.has(type)) continue;
    const url = contactUrl(link?.url || "");
    if (!url) continue;
    const key = url.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    socialLines.push(`item${item}.URL:${url}`);
    socialLines.push(`item${item}.X-ABLabel:${linkLabel(type, link?.label)}`);
    item += 1;
  }

  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${lastName};${firstName};;;`,
    `FN:${card.full_name || ""}`,
    card.designation ? `TITLE:${card.designation}` : "",
    card.company_name ? `ORG:${card.company_name}` : "",
    card.work_email ? `EMAIL;TYPE=WORK:${card.work_email}` : "",
    card.phone_number
      ? `TEL;TYPE=CELL:${(card.phone_country_code || "").replace(/\s/g, "")}${card.phone_number.replace(/\s/g, "")}`
      : "",
    website ? `URL:${website}` : "",
    card.address
      ? `ADR;TYPE=WORK:;;${String(card.address).replace(/\n/g, ",")};;;;`
      : "",
    card.location ? `NOTE:Location: ${card.location}` : "",
    ...socialLines,
    "END:VCARD",
  ];

  return lines.filter(Boolean).join("\n");
}

export function downloadVCardFile(card: VCardLike, filenameBase?: string): void {
  const vcard = buildVCardString(card);
  const base64VCard = btoa(unescape(encodeURIComponent(vcard)));
  const dataUri = `data:text/vcard;charset=utf-8;base64,${base64VCard}`;

  const link = document.createElement("a");
  link.href = dataUri;
  const safe =
    filenameBase ||
    (card.full_name || "contact").replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_-]/g, "");
  link.setAttribute("download", `${safe}.vcf`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
