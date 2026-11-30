/**
 * Public business-card engagement tracking helpers.
 *
 * These fire-and-forget POSTs power the workspace Insights dashboard.
 * They're safe to call from the public /bc/[id] page (no auth required).
 *
 * - trackView: once per sessionStorage session (day-ish), not per render.
 * - trackContactDownload: every vCard save / "Save contact" tap.
 * - trackLinkTap: every outbound link click.
 */

const VISITOR_KEY = "bc_visitor_id";
const VIEW_SESSION_PREFIX = "bc_view_tracked:";

const apiBase = (): string =>
  (typeof process !== "undefined" &&
    (process.env.NEXT_PUBLIC_API_URL as string | undefined)) ||
  "http://localhost:8000/api";

/**
 * Stable anonymous visitor id. Falls back when `crypto.randomUUID` is missing
 * (iOS Safari on plain http, older browsers) so tracking never throws.
 */
export function getVisitorId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `v-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return "anon";
  }
}

async function post(path: string, body: Record<string, unknown>): Promise<void> {
  try {
    await fetch(`${apiBase()}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
  } catch {
    // Swallow — tracking must never disrupt the public card experience.
  }
}

export type PublicCardSource =
  | "share_link"
  | "qr_code"
  | "accessory"
  | "direct"
  | "unknown";

export type PublicLinkType =
  | "url"
  | "email"
  | "phone"
  | "social"
  | "address"
  | "custom";

export function trackView(
  identifier: string,
  opts: { source?: PublicCardSource; referrer?: string } = {},
): void {
  if (!identifier || typeof window === "undefined") return;
  const sessionKey = `${VIEW_SESSION_PREFIX}${identifier}`;
  try {
    if (window.sessionStorage.getItem(sessionKey)) return;
    window.sessionStorage.setItem(sessionKey, "1");
  } catch {
    // If sessionStorage is unavailable, still record the view once per page load.
  }
  const source = opts.source || inferSourceFromLocation();
  const referrer = opts.referrer ?? (document.referrer || "");
  void post(`/public/business-cards/${identifier}/view/`, {
    visitor_id: getVisitorId(),
    source,
    referrer,
  });
}

export function trackContactDownload(identifier: string): void {
  if (!identifier) return;
  void post(`/public/business-cards/${identifier}/contact-download/`, {
    visitor_id: getVisitorId(),
  });
}

export function trackLinkTap(
  identifier: string,
  opts: {
    linkType?: PublicLinkType;
    linkUrl?: string;
    linkLabel?: string;
  } = {},
): void {
  if (!identifier) return;
  void post(`/public/business-cards/${identifier}/link-tap/`, {
    visitor_id: getVisitorId(),
    link_type: opts.linkType || "url",
    link_url: opts.linkUrl || "",
    link_label: opts.linkLabel || "",
  });
}

/**
 * Tag a public card URL (`…/bc/…`) with `src=qr` so opens from a QR scan are
 * counted as "QR scan" instead of "Direct link". Use for every QR payload.
 * Other URLs (custom external destinations) are returned unchanged.
 */
export function withQrSource(url: string): string {
  const value = (url || "").trim();
  if (!value || !/\/bc\//.test(value)) return value;
  try {
    const parsed = new URL(value);
    parsed.searchParams.set("src", "qr");
    return parsed.toString();
  } catch {
    return value;
  }
}

function inferSourceFromLocation(): PublicCardSource {
  if (typeof window === "undefined") return "unknown";
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get("src") || params.get("source") || "").toLowerCase();
    if (raw === "qr") return "qr_code";
    if (raw === "share" || raw === "share_link") return "share_link";
    if (raw === "accessory") return "accessory";
    if (raw === "direct") return "direct";
    if (!document.referrer) return "direct";
    return "share_link";
  } catch {
    return "unknown";
  }
}
