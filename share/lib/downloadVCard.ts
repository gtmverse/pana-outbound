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

function escapeVCard(text?: string | null): string {
  if (!text) return "";
  return String(text)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r/g, "")
    .replace(/\n/g, " ")
    .trim();
}

function fullPhone(code?: string, number?: string): string {
  const rawNum = (number || "").replace(/\s/g, "");
  if (!rawNum || rawNum.startsWith("+")) return rawNum;
  const rawCode = (code || "").replace(/\s/g, "");
  if (!rawCode) return rawNum;
  return rawCode.startsWith("+") ? `${rawCode}${rawNum}` : `+${rawCode}${rawNum}`;
}

function linkLabel(type: string, label?: string) {
  const custom = (label || "").trim();
  if (custom && custom.length <= 40 && !/\s{2,}/.test(custom)) return escapeVCard(custom);
  return LINK_LABELS[type] || "Link";
}

export function vCardFilename(card: VCardLike): string {
  return (card.full_name || "contact").replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_-]/g, "") || "contact";
}

export function buildVCardString(card: VCardLike): string {
  const nameParts = (card.full_name || "").trim().split(/\s+/).filter(Boolean);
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

  const phone = fullPhone(card.phone_country_code, card.phone_number);
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${escapeVCard(lastName)};${escapeVCard(firstName)};;;`,
    `FN:${escapeVCard(card.full_name || "Contact")}`,
    card.designation ? `TITLE:${escapeVCard(card.designation)}` : "",
    card.company_name ? `ORG:${escapeVCard(card.company_name)}` : "",
    card.work_email ? `EMAIL;TYPE=INTERNET,WORK:${card.work_email.trim()}` : "",
    phone ? `TEL;TYPE=CELL,VOICE:${phone}` : "",
    website ? `URL:${website}` : "",
    card.address ? `ADR;TYPE=WORK:;;${escapeVCard(card.address)};;;;` : "",
    card.location ? `NOTE:Location: ${escapeVCard(card.location)}` : "",
    ...socialLines,
    "END:VCARD",
  ];

  // vCard 3.0 (RFC 2426) requires CRLF line breaks; iOS Contacts is strict about it.
  return lines.filter(Boolean).join("\r\n") + "\r\n";
}

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/**
 * Save the card as a contact. With a `cardId` on iOS, navigate to the
 * server-rendered `/bc/{id}/vcard` endpoint: iOS Safari ignores `<a download>`
 * on data:/blob: URLs, so a real text/vcard response is the only way to open
 * the "Create New Contact" sheet.
 */
export function downloadVCardFile(card: VCardLike, cardId?: string): void {
  if (cardId && isIOS()) {
    window.location.href = `/bc/${encodeURIComponent(cardId)}/vcard`;
    return;
  }

  const blob = new Blob([buildVCardString(card)], { type: "text/vcard;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `${vCardFilename(card)}.vcf`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
