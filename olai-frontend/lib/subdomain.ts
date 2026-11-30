import {
  getAppHostname,
  getAppSubdomainOnBase,
  getSharePlatformDomain,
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
  const apiBase =
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
  const hostname = (host || "").split(":")[0];
  try {
    const res = await fetch(
      `${apiBase}/public/workspaces/resolve-host/?host=${encodeURIComponent(hostname)}`,
      { headers: { Accept: "application/json" }, cache: "no-store" },
    );
    if (!res.ok) return null;
    return (await res.json()) as WorkspaceHostResolveResult;
  } catch {
    return null;
  }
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
  const apiBase =
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
  try {
    const res = await fetch(
      `${apiBase}/public/workspaces/resolve/${encodeURIComponent(slug)}/`,
      { headers: { Accept: "application/json" }, cache: "no-store" },
    );
    if (!res.ok) return null;
    return (await res.json()) as WorkspaceResolveResult;
  } catch {
    return null;
  }
}
