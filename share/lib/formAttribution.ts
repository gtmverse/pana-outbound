export type FormAttribution = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  utm_id?: string;
  utm_creative_format?: string;
  utm_marketing_tactic?: string;
  /** QR → form activity attribution (from QR redirect query params) */
  qr_slug?: string;
  activation_id?: string;
  referrer?: string;
  landing_url?: string;
  embed_source?: string;
  is_embed?: boolean;
};

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "utm_creative_format",
  "utm_marketing_tactic",
] as const;

const QR_ATTR_KEYS = ["qr_slug", "activation_id"] as const;

/** Optional iframe src params that pass the host page URL when cross-origin blocks window.top. */
const PARENT_PAGE_URL_PARAMS = [
  "parent_page_url",
  "parent_url",
  "embed_parent_url",
] as const;

export const FORM_ATTRIBUTION_MESSAGE_TYPE = "form_attribution";
export const FORM_ATTRIBUTION_REQUEST_TYPE = "mathiverse_form_attribution_request";

import {
  FORM_EMBED_SCRIPT_SOURCE,
  getPublicFormIdFromLocation,
} from "./formEmbedScript";

export { FORM_EMBED_SCRIPT_SOURCE };

const MAX_LEN = 2048;

/** True when this document runs inside an iframe (including cross-origin parent). */
export function isFormEmbeddedInIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Embed mode from ?embed=1 or iframe detection (client-only iframe check). */
export function resolveIsFormEmbed(embedQuery?: string | null): boolean {
  if (embedQuery === "1" || embedQuery === "true") return true;
  return isFormEmbeddedInIframe();
}

let pendingParentAttribution: Partial<FormAttribution> | null = null;
const updateListeners = new Set<() => void>();

function truncate(value: string): string {
  return value.slice(0, MAX_LEN);
}

function notifyAttributionUpdate(): void {
  for (const fn of updateListeners) {
    try {
      fn();
    } catch {
      /* ignore listener errors */
    }
  }
}

let parentAttributionWaiters = new Set<() => void>();

function notifyParentAttributionWaiters(): void {
  for (const resolve of parentAttributionWaiters) {
    try {
      resolve();
    } catch {
      /* ignore */
    }
  }
  parentAttributionWaiters.clear();
}

function hasParentPageAttribution(attribution: Partial<FormAttribution>): boolean {
  const landing = (attribution.landing_url || "").trim();
  if (!landing) return false;
  try {
    return new URL(landing).hostname !== window.location.hostname;
  } catch {
    return landing !== window.location.href.split("#")[0];
  }
}

let attributionRequestCounter = 0;

function buildAttributionRequestPayload(): Record<string, string> {
  const formId = getPublicFormIdFromLocation();
  attributionRequestCounter += 1;
  const payload: Record<string, string> = {
    type: FORM_ATTRIBUTION_REQUEST_TYPE,
    source: FORM_EMBED_SCRIPT_SOURCE,
  };
  if (formId) payload.formId = formId;
  payload.requestId = String(attributionRequestCounter);
  return payload;
}

/** When embed is cross-origin, ask the host-page embed.js bridge for attribution. */
export function requestParentAttribution(): void {
  if (typeof window === "undefined") return;
  if (window.parent === window) return;

  const payload = buildAttributionRequestPayload();

  const send = (target: Window | null | undefined) => {
    if (!target) return;
    try {
      target.postMessage(payload, "*");
    } catch {
      /* ignore */
    }
  };

  send(window.parent);
  try {
    if (window.top && window.top !== window) {
      send(window.top);
    }
  } catch {
    /* cross-origin top */
  }

  window.setTimeout(() => send(window.parent), 100);
  window.setTimeout(() => {
    send(window.parent);
    try {
      send(window.top);
    } catch {
      /* ignore */
    }
  }, 500);
  window.setTimeout(() => {
    send(window.parent);
    try {
      send(window.top);
    } catch {
      /* ignore */
    }
  }, 1500);
}

/** Re-run capture when parent posts updated attribution (embed). */
export function onFormAttributionUpdate(listener: () => void): () => void {
  updateListeners.add(listener);
  return () => updateListeners.delete(listener);
}

function isTrustedEmbedAttributionMessage(data: Record<string, unknown>): boolean {
  const source = (data.source || "").toString();
  if (source && source !== FORM_EMBED_SCRIPT_SOURCE) return false;

  const formId = getPublicFormIdFromLocation();
  const messageFormId = (data.formId || "").toString().trim();
  if (formId && messageFormId && messageFormId !== formId) return false;

  return true;
}

/** Merge attribution pushed by host-page embed.js via postMessage. */
export function initFormAttributionListener(): () => void {
  if (typeof window === "undefined") return () => {};

  const handler = (event: MessageEvent) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type !== FORM_ATTRIBUTION_MESSAGE_TYPE) return;
    if (!isTrustedEmbedAttributionMessage(data as Record<string, unknown>)) {
      return;
    }

    const merged = parseAttributionFromMessage(data as Record<string, unknown>);
    if (!Object.keys(merged).length) return;

    pendingParentAttribution = {
      ...(pendingParentAttribution || {}),
      ...merged,
    };
    notifyAttributionUpdate();
    if (hasParentPageAttribution(pendingParentAttribution)) {
      notifyParentAttributionWaiters();
    }
  };

  window.addEventListener("message", handler);
  return () => window.removeEventListener("message", handler);
}

function parseAttributionFromMessage(
  data: Record<string, unknown>,
): Partial<FormAttribution> {
  const out: Partial<FormAttribution> = {};

  for (const key of UTM_KEYS) {
    const v = data[key];
    if (typeof v === "string" && v.trim()) {
      out[key] = truncate(v.trim());
    }
  }

  for (const key of QR_ATTR_KEYS) {
    const v = data[key];
    if (typeof v === "string" && v.trim()) {
      out[key] = truncate(v.trim());
    }
  }

  const ref = data.referrer;
  if (typeof ref === "string" && ref.trim()) {
    out.referrer = truncate(ref.trim());
  }

  const landing = data.landing_url;
  if (typeof landing === "string" && landing.trim()) {
    out.landing_url = truncate(landing.trim());
  }

  const src = (data.source || data.embed_source || "").toString().trim();
  if (src) out.embed_source = truncate(src);

  return out;
}

function isSameHostAsForm(url: string): boolean {
  try {
    return new URL(url).hostname === window.location.hostname;
  } catch {
    return url.startsWith(window.location.origin);
  }
}

function captureExplicitParentFromQueryParams(): Partial<FormAttribution> | null {
  if (typeof window === "undefined") return null;

  const params = new URLSearchParams(window.location.search);
  for (const key of PARENT_PAGE_URL_PARAMS) {
    const raw = (params.get(key) || "").trim();
    if (!raw) continue;

    try {
      const parentUrl = new URL(raw);
      parentUrl.hash = "";
      const landing = truncate(parentUrl.toString());
      const out: Partial<FormAttribution> = {
        landing_url: landing,
        embed_source: landing,
      };

      for (const utmKey of UTM_KEYS) {
        const v = (parentUrl.searchParams.get(utmKey) || "").trim();
        if (v) out[utmKey] = truncate(v);
      }

      return out;
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Cross-origin embed fallback: the iframe's document.referrer is usually the parent page
 * (often origin-only under strict-origin-when-cross-origin, but better than the iframe URL).
 */
function captureParentFromEmbedReferrer(): Partial<FormAttribution> | null {
  if (!isFormEmbeddedInIframe()) return null;

  const ref = (document.referrer || "").trim();
  if (!ref) return null;

  try {
    const refUrl = new URL(ref);
    if (isSameHostAsForm(ref)) return null;

    const out: Partial<FormAttribution> = {
      referrer: truncate(ref),
      landing_url: truncate(ref),
      embed_source: truncate(ref),
    };

    for (const key of UTM_KEYS) {
      const v = (refUrl.searchParams.get(key) || "").trim();
      if (v) out[key] = truncate(v);
    }

    return out;
  } catch {
    return {
      referrer: truncate(ref),
      landing_url: truncate(ref),
      embed_source: truncate(ref),
    };
  }
}

/** Never keep the form iframe URL as landing_url when embedded on an external site. */
function applyEmbedParentOverrides(
  attribution: FormAttribution,
  isEmbed: boolean,
): FormAttribution {
  if (!isEmbed || typeof window === "undefined" || !isFormEmbeddedInIframe()) {
    return attribution;
  }

  const landing = (attribution.landing_url || "").trim();
  const referrer = (
    attribution.referrer ||
    document.referrer ||
    ""
  ).trim();

  if (!referrer) {
    return attribution;
  }

  // Already have a parent-page landing URL (postMessage / parent_page_url / bridge).
  if (landing && !isSameHostAsForm(landing)) {
    return attribution;
  }

  if (isSameHostAsForm(referrer)) {
    return attribution;
  }

  const out: FormAttribution = {
    ...attribution,
    landing_url: truncate(referrer),
    embed_source: (attribution.embed_source || truncate(referrer)),
  };

  try {
    const refUrl = new URL(referrer);
    for (const key of UTM_KEYS) {
      if (out[key]) continue;
      const v = (refUrl.searchParams.get(key) || "").trim();
      if (v) out[key] = truncate(v);
    }
  } catch {
    /* ignore malformed referrer */
  }

  return out;
}

/** Same-origin parent window when embedded; null if cross-origin or not in iframe. */
function tryGetAccessibleTopWindow(): Window | null {
  if (typeof window === "undefined") return null;
  try {
    const top = window.top;
    if (!top || top === window) return null;
    void top.location.href;
    return top;
  } catch {
    return null;
  }
}

function landingUrlWithoutHash(win: Window): string {
  try {
    const u = new URL(win.location.href);
    u.hash = "";
    return truncate(u.toString());
  } catch {
    return truncate(win.location.href.split("#")[0]);
  }
}

function captureFromWindow(
  win: Window,
  doc: Document,
): Partial<FormAttribution> {
  const params = new URLSearchParams(win.location.search);
  const out: Partial<FormAttribution> = {};

  for (const key of UTM_KEYS) {
    const v = (params.get(key) || "").trim();
    if (v) out[key] = truncate(v);
  }

  for (const key of QR_ATTR_KEYS) {
    const v = (params.get(key) || "").trim();
    if (v) out[key] = truncate(v);
  }

  const ref = (doc.referrer || "").trim();
  if (ref) out.referrer = truncate(ref);

  const landing = landingUrlWithoutHash(win);
  if (landing) out.landing_url = landing;

  return out;
}

function mergeAttributionLayers(
  ...layers: Array<Partial<FormAttribution> | null | undefined>
): FormAttribution {
  const out: FormAttribution = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const [key, value] of Object.entries(layer)) {
      if (value === undefined || value === null || value === "") continue;
      (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

/** Capture UTMs, referrer, and embed context at page load (client-only). */
export function captureFormAttribution(isEmbed: boolean): FormAttribution {
  if (typeof window === "undefined") return { is_embed: isEmbed };

  const embedded = isEmbed || isFormEmbeddedInIframe();
  const iframeLayer = captureFromWindow(window, document);

  // The iframe's own URL is not the visitor's landing page.
  if (embedded && isFormEmbeddedInIframe()) {
    delete iframeLayer.landing_url;
  }

  const referrerLayer = embedded ? captureParentFromEmbedReferrer() : null;
  const explicitParentLayer = embedded
    ? captureExplicitParentFromQueryParams()
    : null;
  const topWin = embedded ? tryGetAccessibleTopWindow() : null;
  const topLayer =
    topWin != null
      ? captureFromWindow(topWin, topWin.document)
      : null;

  if (topLayer?.landing_url && !topLayer.embed_source) {
    topLayer.embed_source = topLayer.landing_url;
  }

  const merged = mergeAttributionLayers(
    iframeLayer,
    referrerLayer,
    topLayer,
    pendingParentAttribution,
    explicitParentLayer,
  );

  return applyEmbedParentOverrides({ ...merged, is_embed: embedded }, embedded);
}

/**
 * Fresh attribution for submit — re-requests parent page data and waits briefly when embedded.
 * Cross-origin parent URL requires the bridge script on the host page; window.top is blocked.
 */
export async function resolveFormAttributionForSubmit(
  isEmbed: boolean,
  timeoutMs = 1500,
): Promise<FormAttribution> {
  const embedded = isEmbed || isFormEmbeddedInIframe();

  if (!embedded || typeof window === "undefined") {
    return captureFormAttribution(isEmbed);
  }

  const immediate = captureFormAttribution(embedded);
  if (hasParentPageAttribution(immediate)) {
    return immediate;
  }

  requestParentAttribution();

  await new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      parentAttributionWaiters.delete(done);
      resolve();
    };

    const timer = window.setTimeout(done, timeoutMs);
    parentAttributionWaiters.add(done);

    if (hasParentPageAttribution(captureFormAttribution(embedded))) {
      done();
    }
  });

  return captureFormAttribution(embedded);
}

export function formatAttributionSummary(
  attribution: FormAttribution | Record<string, unknown> | null | undefined,
): string {
  if (!attribution || typeof attribution !== "object") return "—";
  const a = attribution as FormAttribution;
  const parts: string[] = [];
  if (a.utm_source) parts.push(a.utm_source);
  if (a.utm_medium) parts.push(a.utm_medium);
  if (parts.length) return parts.join(" / ");
  if (a.embed_source) return a.embed_source;
  if (a.referrer) {
    try {
      return new URL(a.referrer).hostname;
    } catch {
      return a.referrer.slice(0, 40);
    }
  }
  return "—";
}
