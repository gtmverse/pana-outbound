// Vendored from olai-frontend/lib/publicBaseDomain.ts by scripts/sync-card-render.sh — do not edit here.
/**
 * Hostname-only public base domain (no scheme, path, or trailing slash).
 * Accepts misconfigured values like `https://gridapps.in/`.
 */
export function normalizePublicBaseDomain(
  raw: string | null | undefined,
): string {
  let s = (raw ?? "").trim();
  if (!s) return "";

  if (/^https?:\/\//i.test(s)) {
    try {
      const parsed = new URL(s);
      s = parsed.port
        ? `${parsed.hostname}:${parsed.port}`
        : parsed.hostname;
    } catch {
      s = s.replace(/^https?:\/\//i, "").split("/")[0];
    }
  } else {
    s = s.split("/")[0];
  }

  return s.replace(/\/$/, "").replace(/\.$/, "").toLowerCase();
}

export function getPublicBaseDomain(fallback = ""): string {
  return (
    normalizePublicBaseDomain(process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN) ||
    fallback
  );
}

const EVENTS_SHARE_HOST = "eventshare.pana.space";
const OLAI_SHARE_HOST = "olaishare.pana.space";

/** Platform share hostname. Olai links use olaishare.pana.space, the same share app as Events. */
export function getSharePlatformDomain(fallback = ""): string {
  const configured = normalizePublicBaseDomain(process.env.NEXT_PUBLIC_SHARE_DOMAIN);
  if (!configured || configured === EVENTS_SHARE_HOST) {
    if (configured === EVENTS_SHARE_HOST) return OLAI_SHARE_HOST;
    return getPublicBaseDomain(fallback);
  }
  return configured;
}

/**
 * Hostname base for `{slug}.{base}` workspace subdomains.
 * Only NEXT_PUBLIC_PUBLIC_BASE_DOMAIN — not SHARE_DOMAIN — so staging can use a
 * flat share host without wildcard DNS while production sets both explicitly.
 */
export function getWorkspaceSubdomainBase(): string {
  return getPublicBaseDomain();
}

/** Wildcard workspace subdomains require DNS; *.vercel.app preview URLs do not support them. */
export function isWorkspaceSubdomainRoutingAvailable(): boolean {
  const subdomainBase = getWorkspaceSubdomainBase();
  if (!subdomainBase) return false;
  if (subdomainBase.endsWith(".vercel.app") || subdomainBase === "vercel.app") {
    return false;
  }
  return true;
}

/**
 * Absolute origin (scheme + host[:port], no trailing slash).
 * Hostname-only values get https:// (http:// for localhost / 127.0.0.1).
 */
export function normalizePublicOrigin(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).origin;
    } catch {
      return trimmed;
    }
  }

  const host = trimmed.split("/")[0];
  if (!host) return "";
  const isLocal =
    host === "localhost" ||
    host.startsWith("localhost:") ||
    host === "127.0.0.1" ||
    host.startsWith("127.0.0.1:");
  return `${isLocal ? "http" : "https"}://${host}`;
}

/** Full share app origin. Olai uses https://olaishare.pana.space in production. */
export function getSharePlatformOrigin(fallback = ""): string {
  const domain = getSharePlatformDomain(fallback);
  return domain ? normalizePublicOrigin(domain) : "";
}

/** Main app origin with scheme (fallback for public links when share env is unset). */
export function getAppOrigin(): string {
  return normalizePublicOrigin(process.env.NEXT_PUBLIC_APP_DOMAIN);
}

/** Main app hostname (e.g. mathiverse.gridapps.in), not a workspace tenant. */
export function getAppHostname(): string {
  return normalizePublicBaseDomain(process.env.NEXT_PUBLIC_APP_DOMAIN);
}

/** First label of APP_DOMAIN when it sits on PUBLIC_BASE_DOMAIN (e.g. mathiverse). */
export function getAppSubdomainOnBase(baseDomain: string): string | null {
  const base = normalizePublicBaseDomain(baseDomain);
  const appHost = getAppHostname();
  if (!base || !appHost) return null;

  const suffix = `.${base}`;
  if (!appHost.endsWith(suffix)) return null;

  const label = appHost.slice(0, -suffix.length);
  if (!label || label.includes(".")) return null;
  return label;
}
