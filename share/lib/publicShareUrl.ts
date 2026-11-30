/**
 * Build canonical public share URLs (direct links, QR, iframe embed src).
 */

import {
  getWorkspacePublicOriginFromHosts,
  serviceTypeForResource,
  type PublicHostServiceType,
  type WorkspacePublicHost,
} from "./publicHosts";
import { getSharePlatformOrigin } from "./publicBaseDomain";

export type PublicShareResourceType = "form" | "event" | "bc" | "lp";

export function getWorkspacePublicOrigin(
  slug: string | null | undefined,
  subdomainEnabled = true,
  opts: {
    publicHosts?: WorkspacePublicHost[] | null;
    serviceType?: PublicHostServiceType;
  } = {},
): string {
  return getWorkspacePublicOriginFromHosts(
    slug,
    subdomainEnabled,
    opts.publicHosts,
    opts.serviceType || "share",
  );
}

export function getPlatformShareRootUrl(): string {
  return getSharePlatformOrigin();
}

export function getPublicShareUrl(opts: {
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  type: PublicShareResourceType;
  id: string;
  embed?: boolean;
  publicHosts?: WorkspacePublicHost[] | null;
}): string {
  const serviceType = serviceTypeForResource(opts.type);
  const origin = getWorkspacePublicOrigin(
    opts.workspaceSlug,
    opts.subdomainEnabled,
    {
      publicHosts: opts.publicHosts,
      serviceType,
    },
  );
  const pathPrefix = { form: "/f/", event: "/e/", bc: "/bc/", lp: "/lp/" }[opts.type];
  const id = (opts.id || "").trim();
  let url = `${origin}${pathPrefix}${id}`;
  if (opts.embed) {
    url += url.includes("?") ? "&embed=1" : "?embed=1";
  }
  return url;
}
