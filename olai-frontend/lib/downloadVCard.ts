/**
 * Build vCard 3.0 text and trigger a .vcf download in the browser.
 * Configured with RFC 3.0 CRLF line endings and proper iOS Safari/Chrome compatibility.
 * Caption rows store a field key in `url` (phone, website, a headline).
 * Those are labels, not links, so they must not become contact URLs.
 */

export type VCardLike = {
  id?: string;
  public_slug?: string;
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

function linkLabel(type: string, label?: string) {
  const custom = (label || "").trim();
  if (custom && custom.length <= 40 && !/\s{2,}/.test(custom)) return custom;
  return LINK_LABELS[type] || "Link";
}

export function buildVCardString(card: VCardLike): string {
  const nameParts = (card.full_name || "").trim().split(/\s+/).filter(Boolean);
  const lastName = nameParts.length > 1 ? nameParts.pop() || "" : "";
  const firstName = nameParts.join(" ") || (card.full_name || "Contact").trim();

  const fn = escapeVCard(card.full_name || "Contact");
  const n = `${escapeVCard(lastName)};${escapeVCard(firstName)};;;`;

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

  const lines: string[] = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${n}`,
    `FN:${fn}`,
  ];

  if (card.designation) {
    lines.push(`TITLE:${escapeVCard(card.designation)}`);
  }
  if (card.company_name) {
    lines.push(`ORG:${escapeVCard(card.company_name)}`);
  }
  if (card.work_email) {
    lines.push(`EMAIL;TYPE=INTERNET,WORK:${card.work_email.trim()}`);
  }
  if (card.phone_number) {
    const rawCode = (card.phone_country_code || "").replace(/\s/g, "").trim();
    const rawNum = card.phone_number.replace(/\s/g, "").trim();
    let fullPhone = rawNum;
    if (rawNum.startsWith("+")) {
      fullPhone = rawNum;
    } else if (rawCode) {
      fullPhone = rawCode.startsWith("+") ? `${rawCode}${rawNum}` : `+${rawCode}${rawNum}`;
    }
    lines.push(`TEL;TYPE=CELL,VOICE:${fullPhone}`);
  }
  if (website) {
    lines.push(`URL;TYPE=WORK:${website}`);
  }
  if (card.address) {
    lines.push(`ADR;TYPE=WORK:;;${escapeVCard(card.address)};;;;`);
  }
  if (card.location) {
    lines.push(`NOTE:Location: ${escapeVCard(card.location)}`);
  }
  lines.push(...socialLines);
  lines.push("END:VCARD");

  // vCard specification (RFC 2426/6350) strictly requires CRLF (\r\n) line breaks.
  return lines.join("\r\n") + "\r\n";
}

export function downloadVCardFile(
  card: VCardLike,
  filenameBase?: string,
  cardIdentifier?: string
): void {
  const safeName =
    filenameBase ||
    (card.full_name || "contact").replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_-]/g, "") ||
    "contact";

  const isIOS =
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  // Contact-download tracking is done by the caller (trackContactDownload), not here.
  // If we have a card ID, route through the server endpoint with proper
  // Content-Type: text/vcard and Content-Disposition: attachment headers.
  // This is required for iOS Safari and Chrome to reliably trigger "Add to Contacts".
  const targetId = cardIdentifier || card.id || card.public_slug;
  if (targetId && typeof window !== "undefined") {
    const endpointUrl = `/api/bc/${encodeURIComponent(String(targetId))}/vcard`;

    if (isIOS) {
      // In mobile Safari / Chrome on iOS, window.location.href navigates to the vCard
      // attachment, which iOS detects and opens the native Contacts import sheet.
      window.location.href = endpointUrl;
      return;
    }

    const link = document.createElement("a");
    link.href = endpointUrl;
    link.setAttribute("download", `${safeName}.vcf`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }

  // Client-side fallback (preview mode / unsaved cards)
  const vcard = buildVCardString(card);
  const blob = new Blob([vcard], { type: "text/vcard;charset=utf-8" });

  if (isIOS && typeof window !== "undefined") {
    const reader = new FileReader();
    reader.onload = function () {
      if (typeof reader.result === "string") {
        window.location.href = reader.result;
      }
    };
    reader.readAsDataURL(blob);
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `${safeName}.vcf`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
