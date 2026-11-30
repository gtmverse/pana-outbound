/**
 * Shared social link types for business cards (aligns with onboarding + backend JSON).
 */

export const SOCIAL_TYPE_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  twitter: "Twitter",
  facebook: "Facebook",
  instagram: "Instagram",
  github: "GitHub",
  website: "Website",
  other: "Link",
  email: "Email",
  phone: "Phone",
  link: "Link",
  address: "Address",
  location: "Location",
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

export function labelForSocialType(type: string): string {
  const t = (type || "other").toLowerCase();
  return SOCIAL_TYPE_LABELS[t] ?? t.charAt(0).toUpperCase() + t.slice(1);
}

export type SocialLinkRow = {
  type: string;
  url: string;
  /** From template: when true, create/edit card must collect a value for this row. */
  required?: boolean;
};

/** Normalize API/template JSON into rows (create form + previews). */
export function normalizeSocialLinkRows(raw: unknown): SocialLinkRow[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => x != null && typeof x === "object")
    .map((x) => ({
      type: typeof x.type === "string" && x.type ? x.type : "other",
      url: typeof x.url === "string" ? x.url.trim() : "",
      required: x.required === true,
    }));
}

/**
 * When editing a card, URLs come from the API; required flags come from the template.
 */
export function mergeTemplateSocialLinksWithCard(
  templateLinks: SocialLinkRow[],
  cardLinks: Array<{ type: string; url: string }> | undefined,
): SocialLinkRow[] {
  const card = cardLinks || [];
  if (templateLinks.length === card.length) {
    return templateLinks.map((row, i) => ({
      ...row,
      url: (card[i]?.url || "").trim(),
    }));
  }
  const used = new Set<number>();
  return templateLinks.map((row) => {
    const idx = card.findIndex(
      (c, i) => c.type === row.type && !used.has(i),
    );
    if (idx < 0) return { ...row, url: "" };
    used.add(idx);
    return { ...row, url: (card[idx].url || "").trim() };
  });
}

/** Placeholder text for the business-card social link value field (not always a URL). */
export function placeholderForSocialLinkInput(type: string): string {
  const t = (type || "other").toLowerCase();
  if (t === "phone") return "+1 555 123 4567";
  if (t === "email") return "name@company.com";
  if (t === "address" || t === "location") {
    return "Address or https://maps…";
  }
  return "Paste link here";
}

/** Hint for mobile keyboards; use with type="text" so partial URLs stay editable. */
export function inputModeForSocialLink(type: string):
  | "text"
  | "url"
  | "email"
  | "tel" {
  const t = (type || "other").toLowerCase();
  if (t === "phone") return "tel";
  if (t === "email") return "email";
  if (t === "address" || t === "location") return "text";
  return "url";
}

/** Infer platform from URL (same rules as onboarding BusinessCardSetup). */
export function detectSocialPlatformFromUrl(raw: string): string {
  const urlLower = raw.trim().toLowerCase();
  if (urlLower.includes("linkedin.com")) return "linkedin";
  if (urlLower.includes("twitter.com") || urlLower.includes("x.com"))
    return "twitter";
  if (urlLower.includes("facebook.com")) return "facebook";
  if (urlLower.includes("instagram.com")) return "instagram";
  if (urlLower.includes("github.com")) return "github";
  if (urlLower.startsWith("http://") || urlLower.startsWith("https://"))
    return "website";
  return "other";
}

/** Profile URL prefixes used to expand a typed handle into a full link. */
export const SOCIAL_PROFILE_PREFIX: Record<string, string> = {
  instagram: "https://instagram.com/",
  twitter: "https://x.com/",
  facebook: "https://facebook.com/",
  linkedin: "https://linkedin.com/in/",
  github: "https://github.com/",
  youtube: "https://youtube.com/@",
  tiktok: "https://tiktok.com/@",
  threads: "https://threads.net/@",
  snapchat: "https://snapchat.com/add/",
  twitch: "https://twitch.tv/",
  yelp: "https://yelp.com/biz/",
  telegram: "https://t.me/",
  calendly: "https://calendly.com/",
  paypal: "https://paypal.me/",
  venmo: "https://venmo.com/",
  cashapp: "https://cash.app/$",
  notion: "https://notion.so/",
  discord: "https://discord.gg/",
};

function stripHandleDecorators(value: string) {
  return value.trim().replace(/^[@$]+/, "").replace(/\/+$/, "");
}

function looksLikeUrl(value: string) {
  const v = value.trim();
  return (
    /^https?:\/\//i.test(v) ||
    /^[a-z0-9.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(v)
  );
}

function withHttps(value: string) {
  const v = value.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`;
}

/** Handle/username from a typed value or stored profile URL. */
export function handleFromSocialInput(type: string, raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (!looksLikeUrl(trimmed) && !trimmed.includes("/")) {
    return stripHandleDecorators(trimmed.split(/[?#]/)[0]);
  }
  try {
    const url = new URL(withHttps(trimmed));
    const parts = url.pathname.split("/").filter(Boolean);
    if (type === "linkedin") {
      const inIdx = parts.findIndex((part) => part === "in" || part === "company");
      if (inIdx >= 0 && parts[inIdx + 1]) {
        return stripHandleDecorators(parts[inIdx + 1]);
      }
    }
    if (parts.length) return stripHandleDecorators(decodeURIComponent(parts[parts.length - 1]));
    return stripHandleDecorators(url.hostname.replace(/^www\./, ""));
  } catch {
    return stripHandleDecorators(trimmed.split(/[/?#]/)[0]);
  }
}

/** Live profile URL shown while typing a handle. */
export function previewUrlForSocialInput(type: string, raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (looksLikeUrl(trimmed)) {
    return withHttps(trimmed).replace(/\/$/, "");
  }
  const prefix = SOCIAL_PROFILE_PREFIX[type];
  if (prefix) {
    const handle = handleFromSocialInput(type, trimmed);
    return handle ? `${prefix}${handle}` : "";
  }
  if (type === "website" || type === "link") {
    return looksLikeUrl(trimmed) ? withHttps(trimmed).replace(/\/$/, "") : "";
  }
  if (type === "email" && trimmed.includes("@")) {
    return `mailto:${trimmed}`;
  }
  return "";
}

/** Persist the expanded URL when the user typed a handle. */
export function canonicalizeSocialUrl(type: string, raw: string): string {
  return previewUrlForSocialInput(type, raw) || (raw || "").trim();
}

/** Show the handle in the input when the stored value is a known profile URL. */
export function displaySocialInputValue(type: string, stored: string): string {
  const value = (stored || "").trim();
  if (!value) return "";
  const handle = handleFromSocialInput(type, value);
  if (!handle || !SOCIAL_PROFILE_PREFIX[type]) return value;
  const rebuilt = previewUrlForSocialInput(type, handle);
  const norm = (url: string) =>
    url.replace(/\/$/, "").replace(/https?:\/\/www\./i, "https://").toLowerCase();
  if (rebuilt && norm(rebuilt) === norm(value)) return handle;
  return value;
}
