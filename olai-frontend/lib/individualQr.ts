import {
  DEFAULT_QR_DESIGN,
  normalizeQrDesign,
  type QrDesignConfig,
  type QrDotStyle,
  type QrCornerStyle,
} from "@/lib/qr-design-config";

export type IndividualQrType =
  | "website"
  | "file"
  | "images"
  | "vcard-plus"
  | "video"
  | "multi-url"
  | "socials"
  | "app"
  | "text"
  | "vcard"
  | "url"
  | "whatsapp"
  | "wifi"
  | "email"
  | "sms"
  | "phone"
  | "location"
  | "pdf-link";

export type SocialNetwork =
  | "linkedin"
  | "instagram"
  | "x"
  | "youtube"
  | "tiktok"
  | "facebook"
  | "custom";

export type QrPattern = "classic" | "rounded" | "thin" | "smooth" | "circles";
export type QrFrame =
  | "none"
  | "plain"
  | "scan-gray"
  | "scan-orange"
  | "scan-purple"
  | "scan-blue"
  | "banner"
  | "envelope"
  | "hand"
  | "card"
  | "mug"
  | "scooter"
  | "coffee"
  | "chef"
  | "tag"
  | "ribbon"
  | "bubble"
  | "board"
  | "drink"
  | "sash"
  | "takeaway"
  | "cloche"
  | "tote";

export type IndividualQrFields = {
  url: string;
  text: string;
  phone: string;
  smsNumber: string;
  smsBody: string;
  emailTo: string;
  emailSubject: string;
  emailBody: string;
  whatsappNumber: string;
  whatsappBody: string;
  wifiSsid: string;
  wifiPassword: string;
  wifiSecurity: "WPA" | "WEP" | "nopass";
  latitude: string;
  longitude: string;
  locationLabel: string;
  fullName: string;
  company: string;
  jobTitle: string;
  vcardPhone: string;
  vcardEmail: string;
  vcardWebsite: string;
  vcardAddress: string;
  socials: { id: string; network: SocialNetwork; url: string }[];
  appIos: string;
  appAndroid: string;
  pdfLink: string;
  fileUrl: string;
  fileName: string;
  links: { id: string; label: string; url: string }[];
  hostedSlug: string;
  websiteUrl: string;
  multiCountry: boolean;
  countries: { id: string; country: string; url: string }[];
  scheduleEnabled: boolean;
  scheduleStart: string;
  scheduleEnd: string;
  startDate: string;
  scanLimit: string;
  pagePassword: string;
  images: { id: string; url: string; name: string }[];
  videoUrl: string;
};

export type IndividualQrDesign = QrDesignConfig & {
  pattern: QrPattern;
  frame: QrFrame;
  templateId: string;
  logoSize: number;
  logoMargin: number;
  outerMargin: number;
  trackGps: boolean;
  frameText: string;
  frameTextColor: string;
};

export type StoredIndividualQr = {
  id: string;
  title: string;
  type: IndividualQrType;
  fields: IndividualQrFields;
  design: IndividualQrDesign;
  createdAt: string;
  updatedAt: string;
};

export const DYNAMIC_QR_TYPES: { id: IndividualQrType; label: string; hint: string }[] = [
  { id: "website", label: "Website", hint: "Open a URL" },
  { id: "file", label: "PDF", hint: "Show a PDF" },
  { id: "images", label: "Images", hint: "Show an image gallery" },
  { id: "vcard-plus", label: "vCard Plus", hint: "Share contact details" },
  { id: "video", label: "Video", hint: "Show a video" },
  { id: "multi-url", label: "List of links", hint: "Group links" },
  { id: "socials", label: "Social media", hint: "Share your social profiles" },
  { id: "app", label: "Apps", hint: "Redirect to an app store" },
];

export const STATIC_QR_TYPES: { id: IndividualQrType; label: string; hint: string }[] = [
  { id: "text", label: "Text", hint: "Displays plain text" },
  { id: "vcard", label: "vCard", hint: "Share and store your contact details" },
  { id: "url", label: "URL", hint: "Open a URL" },
  { id: "whatsapp", label: "WhatsApp", hint: "Send a WhatsApp message" },
  { id: "wifi", label: "Wi-Fi", hint: "Connect to a Wi-Fi network" },
  { id: "email", label: "Email", hint: "Send an email with a predefined text" },
  { id: "sms", label: "SMS", hint: "Send a text message" },
  { id: "phone", label: "Phone", hint: "Call a phone number" },
];

export const QR_TYPE_OPTIONS: { id: IndividualQrType; label: string }[] = [
  ...DYNAMIC_QR_TYPES,
  ...STATIC_QR_TYPES,
  { id: "location", label: "Location" },
  { id: "pdf-link", label: "PDF link" },
];

const PATTERN_STYLE: Record<
  QrPattern,
  { dotStyle: QrDotStyle; cornerSquareStyle: QrCornerStyle; cornerDotStyle: QrCornerStyle }
> = {
  classic: { dotStyle: "square", cornerSquareStyle: "square", cornerDotStyle: "square" },
  rounded: { dotStyle: "rounded", cornerSquareStyle: "rounded", cornerDotStyle: "rounded" },
  thin: { dotStyle: "classy", cornerSquareStyle: "square", cornerDotStyle: "square" },
  smooth: { dotStyle: "extra-rounded", cornerSquareStyle: "extra-rounded", cornerDotStyle: "dot" },
  circles: { dotStyle: "dots", cornerSquareStyle: "dot", cornerDotStyle: "dot" },
};

export const QR_PATTERNS: { id: QrPattern; label: string }[] = [
  { id: "classic", label: "Classic" },
  { id: "rounded", label: "Rounded" },
  { id: "thin", label: "Thin" },
  { id: "smooth", label: "Smooth" },
  { id: "circles", label: "Circles" },
];

export const QR_FRAMES: { id: QrFrame; label: string; color: string }[] = [
  { id: "none", label: "None", color: "#ffffff" },
  { id: "banner", label: "Banner", color: "#2563eb" },
  { id: "mug", label: "Mug", color: "#ffffff" },
  { id: "bubble", label: "Bubble", color: "#ffffff" },
];

const LEGACY_FRAMES: { id: QrFrame; label: string; color: string }[] = [
  { id: "plain", label: "Plain", color: "#e5e7eb" },
  { id: "scan-gray", label: "Scan me", color: "#f3f4f6" },
  { id: "scan-orange", label: "Scan me", color: "#f97316" },
  { id: "scan-purple", label: "Scan me", color: "#7c3aed" },
  { id: "scan-blue", label: "Scan me", color: "#2563eb" },
];

export function frameColor(id: QrFrame) {
  return [...QR_FRAMES, ...LEGACY_FRAMES].find((item) => item.id === id)?.color || "#ffffff";
}

export const QR_TEMPLATES: {
  id: string;
  label: string;
  backgroundColor: string;
  dotColor: string;
  cornerColor: string;
  pattern: QrPattern;
  logoPreset: string;
}[] = [
  { id: "classic", label: "Classic", backgroundColor: "#ffffff", dotColor: "#111111", cornerColor: "#111111", pattern: "classic", logoPreset: "none" },
  { id: "facebook", label: "Social", backgroundColor: "#ffffff", dotColor: "#1877F2", cornerColor: "#1877F2", pattern: "rounded", logoPreset: "none" },
  { id: "instagram", label: "Gradient", backgroundColor: "#ffffff", dotColor: "#c13584", cornerColor: "#833ab4", pattern: "circles", logoPreset: "none" },
  { id: "rocket", label: "Launch", backgroundColor: "#ffffff", dotColor: "#0284c7", cornerColor: "#ea580c", pattern: "rounded", logoPreset: "link" },
  { id: "shop", label: "Shop", backgroundColor: "#1c1917", dotColor: "#fb7185", cornerColor: "#fb7185", pattern: "smooth", logoPreset: "none" },
  { id: "info", label: "Info", backgroundColor: "#ffffff", dotColor: "#111827", cornerColor: "#111827", pattern: "classic", logoPreset: "scan-me" },
];

export function emptyFields(): IndividualQrFields {
  return {
    url: "https://",
    text: "",
    phone: "",
    smsNumber: "",
    smsBody: "",
    emailTo: "",
    emailSubject: "",
    emailBody: "",
    whatsappNumber: "",
    whatsappBody: "",
    wifiSsid: "",
    wifiPassword: "",
    wifiSecurity: "WPA",
    latitude: "",
    longitude: "",
    locationLabel: "",
    fullName: "",
    company: "",
    jobTitle: "",
    vcardPhone: "",
    vcardEmail: "",
    vcardWebsite: "",
    vcardAddress: "",
    socials: [{ id: "s1", network: "linkedin", url: "" }],
    appIos: "",
    appAndroid: "",
    pdfLink: "https://",
    fileUrl: "",
    fileName: "",
    links: [
      { id: "l1", label: "", url: "https://" },
      { id: "l2", label: "", url: "https://" },
    ],
    hostedSlug: "",
    websiteUrl: "https://",
    multiCountry: false,
    countries: [],
    scheduleEnabled: false,
    scheduleStart: "09:00",
    scheduleEnd: "18:00",
    startDate: "",
    scanLimit: "",
    pagePassword: "",
    images: [],
    videoUrl: "",
  };
}

export function defaultDesign(): IndividualQrDesign {
  return {
    ...DEFAULT_QR_DESIGN,
    pattern: "classic",
    frame: "none",
    templateId: "classic",
    logoSize: 0.28,
    logoMargin: 6,
    outerMargin: 12,
    trackGps: false,
    frameText: "Scan me!",
    frameTextColor: "",
  };
}

export function applyPattern(design: IndividualQrDesign, pattern: QrPattern): IndividualQrDesign {
  return { ...design, pattern, ...PATTERN_STYLE[pattern] };
}

export function applyTemplate(design: IndividualQrDesign, templateId: string): IndividualQrDesign {
  const template = QR_TEMPLATES.find((item) => item.id === templateId) || QR_TEMPLATES[0];
  return applyPattern(
    {
      ...design,
      templateId: template.id,
      backgroundColor: template.backgroundColor,
      dotColor: template.dotColor,
      cornerColor: template.cornerColor,
      logoPreset: template.logoPreset,
      logoDataUrl: null,
      backgroundTransparent: false,
    },
    template.pattern,
  );
}

export function toQrDesign(design: IndividualQrDesign): QrDesignConfig {
  return normalizeQrDesign(design);
}

function digits(value: string) {
  return value.replace(/[^\d+]/g, "");
}

function escapeWifi(value: string) {
  return value.replace(/([\\;,:"])/g, "\\$1");
}

export function hostedQrUrl(origin: string, slug: string) {
  const base = (origin || "").replace(/\/$/, "");
  return `${base}/iq/${encodeURIComponent(slug)}`;
}

function isLocalOrigin(origin: string) {
  const raw = (origin || "").trim();
  if (!raw) return true;
  try {
    const host = new URL(raw).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0";
  } catch {
    return /localhost|127\.0\.0\.1/.test(raw);
  }
}

/** A destination the user typed. Bare domains get https. Placeholders like "https://" stay empty. */
export function absoluteHttpUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "https://" || trimmed === "http://") return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  if (/^[\w.-]+\.[a-z]{2,}([/:?#]|$)/i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

function vcardPayload(fields: IndividualQrFields) {
  const website = absoluteHttpUrl(fields.vcardWebsite);
  const rawName = fields.fullName.trim();
  const nameParts = rawName.split(/\s+/).filter(Boolean);
  const lastName = nameParts.length > 1 ? nameParts.pop() || "" : "";
  const firstName = nameParts.join(" ") || rawName;

  const escapeVal = (str: string) =>
    str
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r/g, "")
      .replace(/\n/g, " ");

  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    rawName ? `N:${escapeVal(lastName)};${escapeVal(firstName)};;;` : "",
    rawName ? `FN:${escapeVal(rawName)}` : "",
    fields.company.trim() ? `ORG:${escapeVal(fields.company.trim())}` : "",
    fields.jobTitle.trim() ? `TITLE:${escapeVal(fields.jobTitle.trim())}` : "",
    fields.vcardPhone.trim() ? `TEL;TYPE=CELL,VOICE:${fields.vcardPhone.trim()}` : "",
    fields.vcardEmail.trim() ? `EMAIL;TYPE=INTERNET,WORK:${fields.vcardEmail.trim()}` : "",
    website ? `URL;TYPE=WORK:${website}` : "",
    fields.vcardAddress.trim() ? `ADR;TYPE=WORK:;;${escapeVal(fields.vcardAddress.trim())};;;;` : "",
    "END:VCARD",
  ].filter(Boolean);
  return lines.length > 3 ? lines.join("\r\n") + "\r\n" : "";
}

function firstHttp(values: string[]) {
  return values.map((value) => absoluteHttpUrl(value)).find(Boolean) || "";
}

/** The value a scan should open, taken from the fields the user filled in. */
export function directQrPayload(type: IndividualQrType, fields: IndividualQrFields): string {
  switch (type) {
    case "url":
      return absoluteHttpUrl(fields.url);
    case "pdf-link":
      return absoluteHttpUrl(fields.pdfLink);
    case "text":
      return fields.text.trim();
    case "phone":
      return fields.phone.trim() ? `tel:${digits(fields.phone)}` : "";
    case "sms": {
      const number = digits(fields.smsNumber);
      if (!number) return "";
      const body = fields.smsBody.trim();
      return body ? `SMSTO:${number}:${body}` : `sms:${number}`;
    }
    case "email": {
      const to = fields.emailTo.trim();
      if (!to) return "";
      const params = new URLSearchParams();
      if (fields.emailSubject.trim()) params.set("subject", fields.emailSubject.trim());
      if (fields.emailBody.trim()) params.set("body", fields.emailBody.trim());
      const query = params.toString();
      return query ? `mailto:${to}?${query}` : `mailto:${to}`;
    }
    case "whatsapp": {
      const number = digits(fields.whatsappNumber).replace(/^\+/, "");
      if (!number) return "";
      const text = fields.whatsappBody.trim();
      return text
        ? `https://wa.me/${number}?text=${encodeURIComponent(text)}`
        : `https://wa.me/${number}`;
    }
    case "wifi": {
      if (!fields.wifiSsid.trim()) return "";
      const security = fields.wifiSecurity === "nopass" ? "nopass" : fields.wifiSecurity;
      const password = security === "nopass" ? "" : escapeWifi(fields.wifiPassword);
      return `WIFI:T:${security};S:${escapeWifi(fields.wifiSsid.trim())};P:${password};;`;
    }
    case "location": {
      const lat = fields.latitude.trim();
      const lng = fields.longitude.trim();
      if (!lat || !lng) return "";
      const label = fields.locationLabel.trim();
      return label ? `geo:${lat},${lng}?q=${lat},${lng}(${encodeURIComponent(label)})` : `geo:${lat},${lng}`;
    }
    case "vcard":
    case "vcard-plus":
      return vcardPayload(fields);
    case "website":
      return firstHttp([
        fields.websiteUrl,
        ...fields.countries.map((row) => row.url),
      ]);
    case "file":
      return fields.fileUrl.trim();
    case "video":
      return absoluteHttpUrl(fields.videoUrl);
    case "images":
      return fields.images.find((row) => row.url.trim())?.url.trim() || "";
    case "multi-url":
      return firstHttp(fields.links.map((row) => row.url));
    case "socials":
      return firstHttp(fields.socials.map((row) => row.url));
    case "app":
      return firstHttp([fields.appIos, fields.appAndroid]);
    default:
      return "";
  }
}

export function qrContentError(type: IndividualQrType) {
  switch (type) {
    case "website":
    case "url":
    case "pdf-link":
      return "Add a website address";
    case "file":
      return "Upload a file first";
    case "images":
      return "Upload an image first";
    case "video":
      return "Add a video link";
    case "multi-url":
      return "Add at least one link";
    case "socials":
      return "Add at least one social link";
    case "app":
      return "Add an app store link";
    case "vcard":
    case "vcard-plus":
      return "Add a name";
    case "text":
      return "Add some text";
    case "phone":
    case "sms":
    case "whatsapp":
      return "Add a phone number";
    case "email":
      return "Add an email address";
    case "wifi":
      return "Add a network name";
    case "location":
      return "Add a latitude and longitude";
    default:
      return "Fill in the details for this QR code";
  }
}

export function buildQrPayload(
  type: IndividualQrType,
  fields: IndividualQrFields,
  origin: string,
): string {
  if (hostKind(type) && fields.hostedSlug && origin && !isLocalOrigin(origin)) {
    return hostedQrUrl(origin, fields.hostedSlug);
  }
  return directQrPayload(type, fields);
}

export function qrTypeLabel(type: IndividualQrType) {
  return QR_TYPE_OPTIONS.find((item) => item.id === type)?.label || "QR code";
}

export function hostKind(type: IndividualQrType) {
  switch (type) {
    case "website":
      return "website";
    case "file":
      return "file";
    case "images":
      return "images";
    case "vcard-plus":
      return "vcard";
    case "video":
      return "video";
    case "multi-url":
      return "multi";
    case "socials":
      return "socials";
    case "app":
      return "app";
    default:
      return null;
  }
}

export function typeNeedsHost(type: IndividualQrType) {
  return hostKind(type) !== null;
}

export function hostedContent(type: IndividualQrType, fields: IndividualQrFields) {
  return {
    url: absoluteHttpUrl(fields.websiteUrl),
    multiCountry: fields.multiCountry,
    countries: fields.countries
      .map((row) => ({ country: row.country.trim(), url: absoluteHttpUrl(row.url) }))
      .filter((row) => row.country || row.url),
    scheduleEnabled: fields.scheduleEnabled,
    scheduleStart: fields.scheduleStart,
    scheduleEnd: fields.scheduleEnd,
    startDate: fields.startDate,
    scanLimit: fields.scanLimit.trim(),
    password: fields.pagePassword,
    images: fields.images.map((row) => ({ url: row.url, name: row.name })),
    videoUrl: absoluteHttpUrl(fields.videoUrl),
    socials: fields.socials
      .map((row) => ({ network: row.network, url: absoluteHttpUrl(row.url) }))
      .filter((row) => row.url),
    appIos: absoluteHttpUrl(fields.appIos),
    appAndroid: absoluteHttpUrl(fields.appAndroid),
    vcard: {
      fullName: fields.fullName.trim(),
      company: fields.company.trim(),
      jobTitle: fields.jobTitle.trim(),
      phone: fields.vcardPhone.trim(),
      email: fields.vcardEmail.trim(),
      website: absoluteHttpUrl(fields.vcardWebsite),
      address: fields.vcardAddress.trim(),
    },
  };
}

const PREFIX = "pana-individual-qr:";

function storageKey(workspaceId: string) {
  return `${PREFIX}${workspaceId}`;
}

export function loadIndividualQrs(workspaceId: string): StoredIndividualQr[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey(workspaceId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.id === "string");
  } catch {
    return [];
  }
}

export function saveIndividualQr(workspaceId: string, item: StoredIndividualQr) {
  const next = [item, ...loadIndividualQrs(workspaceId).filter((row) => row.id !== item.id)];
  localStorage.setItem(storageKey(workspaceId), JSON.stringify(next));
  return next;
}

export function deleteIndividualQr(workspaceId: string, id: string) {
  const next = loadIndividualQrs(workspaceId).filter((row) => row.id !== id);
  localStorage.setItem(storageKey(workspaceId), JSON.stringify(next));
  return next;
}

export function normalizeStoredQr(item: StoredIndividualQr): StoredIndividualQr {
  return {
    ...item,
    fields: { ...emptyFields(), ...(item.fields || {}) },
    design: { ...defaultDesign(), ...(item.design || {}) },
  };
}
