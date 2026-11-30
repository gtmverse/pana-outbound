import {
  getAppHostname,
  getAppSubdomainOnBase,
  getSharePlatformDomain,
  isShareAppHost,
  normalizePublicBaseDomain,
} from "./publicBaseDomain";

const RESERVED_SUBDOMAINS = new Set([
  "www",
  "app",
  "api",
  "admin",
  "mail",
  "static",
  "assets",
  "help",
  "support",
  "status",
  "blog",
]);

/** Parse workspace tenant slug from Host (e.g. abc.share.example.com → abc). */
export function parseTenantSubdomain(
  host: string,
  baseDomain?: string,
): string | null {
  const base = normalizePublicBaseDomain(baseDomain || getSharePlatformDomain());
  if (!base || !host) return null;

  const hostWithoutPort = host.split(":")[0].toLowerCase();
  const appHost = getAppHostname();

  if (appHost && hostWithoutPort === appHost) {
    return null;
  }

  if (hostWithoutPort === base || hostWithoutPort === `www.${base}`) {
    return null;
  }

  const suffix = `.${base}`;
  if (!hostWithoutPort.endsWith(suffix)) return null;

  const sub = hostWithoutPort.slice(0, -suffix.length);
  if (!sub || sub.includes(".")) return null;
  if (RESERVED_SUBDOMAINS.has(sub)) return null;

  const appSub = getAppSubdomainOnBase(base);
  if (appSub && sub === appSub) return null;

  return sub;
}

const DEFAULT_API_URL = "http://localhost:8000/api";
const MIDDLEWARE_FETCH_TIMEOUT_MS = 5_000;

/** API base for edge middleware (also checks server-only overrides). */
export function getMiddlewareApiBaseUrl(): string {
  return (
    process.env.SHARE_API_URL ||
    process.env.API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    DEFAULT_API_URL
  ).replace(/\/$/, "");
}

/** Platform share apex — no custom-host lookup required. */
export function isSharePlatformApexHost(
  hostWithoutPort: string,
  baseDomain?: string,
): boolean {
  const host = (hostWithoutPort || "").toLowerCase();
  if (!host) return false;
  if (isShareAppHost(host)) return true;
  const base = normalizePublicBaseDomain(baseDomain || getSharePlatformDomain());
  if (!base) return false;
  return host === base || host === `www.${base}`;
}

/**
 * Workspace custom hostnames need resolve-host.
 * eventshare.pana.space and olaishare.pana.space are this same app.
 * Platform apex and {slug}.{base} subdomains are handled without that call.
 */
export function needsCustomHostLookup(
  hostWithoutPort: string,
  baseDomain?: string,
): boolean {
  const host = (hostWithoutPort || "").toLowerCase();
  if (!host) return false;
  if (isShareAppHost(host)) return false;

  const appHost = getAppHostname();
  if (appHost && host === appHost) return false;
  if (isSharePlatformApexHost(host, baseDomain)) return false;
  if (parseTenantSubdomain(host, baseDomain)) return false;

  return true;
}

async function fetchPublicJson<T>(
  path: string,
  timeoutMs = MIDDLEWARE_FETCH_TIMEOUT_MS,
): Promise<T | null> {
  const apiBase = getMiddlewareApiBaseUrl();
  const url = `${apiBase}${path}`;

  if (
    process.env.NODE_ENV === "production" &&
    /localhost|127\.0\.0\.1/.test(apiBase)
  ) {
    console.error(
      "[share:middleware] API URL resolves to localhost — set NEXT_PUBLIC_API_URL on the share service.",
    );
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type WorkspaceHostResolveResult = {
  found: boolean;
  resolution?: "custom_hostname" | "platform_root" | "platform_subdomain";
  hostname?: string;
  service_type?: string;
  slug?: string;
  canonical_slug?: string;
  redirect?: boolean;
  workspace_id?: string;
  platform_domain?: string;
};

export async function resolveWorkspaceHost(
  host: string,
): Promise<WorkspaceHostResolveResult | null> {
  const hostname = (host || "").split(":")[0];
  return fetchPublicJson<WorkspaceHostResolveResult>(
    `/public/workspaces/resolve-host/?host=${encodeURIComponent(hostname)}`,
  );
}
export type WorkspaceResolveResult = {
  found: boolean;
  slug?: string;
  canonical_slug?: string;
  redirect?: boolean;
  workspace_id?: string;
};

export async function resolveWorkspaceSlug(
  slug: string,
): Promise<WorkspaceResolveResult | null> {
  return fetchPublicJson<WorkspaceResolveResult>(
    `/public/workspaces/resolve/${encodeURIComponent(slug)}/`,
  );
}