import type { FormField, FieldType } from "./field-types";

/** Matches backend/common/email_domain.py consumer domains (best-effort). */
const CONSUMER_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.co.in",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "mail.com",
  "gmx.com",
  "gmx.net",
  "hey.com",
  "fastmail.com",
]);

const DISPOSABLE_DOMAIN_FRAGMENTS = [
  "temp-mail",
  "tempmail",
  "throwaway",
  "guerrillamail",
  "mailinator",
  "10minutemail",
  "trashmail",
  "fakeinbox",
  "dispostable",
  "getnada",
  "yopmail",
  "sharklasers",
];

export const BUSINESS_EMAIL_ONLY_ERROR =
  "Only business email addresses are supported";

export function extractEmailDomain(email: string): string {
  if (!email || !email.includes("@")) return "";
  return email.split("@").pop()?.trim().toLowerCase() ?? "";
}

export function isBusinessEmail(email: string): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  if (domain.endsWith(".onmicrosoft.com")) return true;
  if (CONSUMER_EMAIL_DOMAINS.has(domain)) return false;
  for (const frag of DISPOSABLE_DOMAIN_FRAGMENTS) {
    if (domain.includes(frag)) return false;
  }
  return true;
}

export function generateFieldId() {
  return `f_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultField(type: FieldType): FormField {
  const labels: Partial<Record<FieldType, string>> = {
    text: "Text Field",
    email: "Email",
    phone: "Phone Number",
    whatsapp: "WhatsApp Number",
    number: "Number",
    dropdown: "Dropdown",
    multiselect: "Multi-select",
    checkbox: "I agree",
    radio: "Choose one",
    textarea: "Message",
    date: "Date",
    rating: "Rating",
    heading: "Section Heading",
    divider: "",
    embed: "Embedded content",
  };
  return {
    id: generateFieldId(),
    type,
    label: labels[type] ?? "New Field",
    required: ["email"].includes(type),
    options: ["dropdown", "multiselect", "radio"].includes(type)
      ? ["Option 1", "Option 2", "Option 3"]
      : [],
    max: type === "rating" ? 5 : undefined,
    width: "full",
    embed_url: type === "embed" ? "" : undefined,
    embed_height: type === "embed" ? 600 : undefined,
    embed_html: type === "embed" ? "" : undefined,
  };
}

/** Extract a safe https URL from a bare URL or pasted iframe / widget HTML (src, data-url). */
export function safeEmbedSrc(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return normalizeEmbedUrl(trimmed);
  let fromAttr: string | null = null;
  const srcM = trimmed.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
  if (srcM?.[1] && /^https:\/\//i.test(srcM[1])) fromAttr = srcM[1];
  if (!fromAttr) {
    const dataUrlM = trimmed.match(/\bdata-url\s*=\s*["']([^"']+)["']/i);
    if (dataUrlM?.[1] && /^https:\/\//i.test(dataUrlM[1])) fromAttr = dataUrlM[1];
  }
  if (fromAttr) return normalizeEmbedUrl(fromAttr);
  return null;
}

/** Calendars/widgets often require query params or refuse bare profile URLs inside iframes. */
export function normalizeEmbedUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return url;
    const host = u.hostname.replace(/^www\./i, "");
    if (
      host === "calendly.com" &&
      !u.pathname.startsWith("/embed/") &&
      !u.searchParams.has("embed_type")
    ) {
      u.searchParams.set("embed_type", "Inline");
    }
    return u.toString();
  } catch {
    return url;
  }
}

/** Normalized pixel height for embed iframes (API may send string). */
export function parseEmbedHeight(
  field: Pick<FormField, "embed_height"> | { embed_height?: number | string | null }
): number {
  const v = field.embed_height;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 600;
  return Math.min(2400, Math.max(120, Math.round(n)));
}
