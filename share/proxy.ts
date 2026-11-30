import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  applyEmbeddableFrameHeaders,
  applyNonEmbeddableFrameHeaders,
  isEmbeddablePath,
  parseEmbeddableResource,
  resolveFrameAncestors,
} from "@/lib/embedOrigins";
import { getSharePlatformDomain } from "@/lib/publicBaseDomain";
import {
  needsCustomHostLookup,
  parseTenantSubdomain,
  resolveWorkspaceHost,
  resolveWorkspaceSlug,
} from "@/lib/subdomain";

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|js)$).*)",
  ],
};

const TENANT_HEADER = "x-tenant-slug";
const WORKSPACE_ID_HEADER = "x-workspace-id";
const SERVICE_TYPE_HEADER = "x-public-service-type";
const HOST_RESOLUTION_HEADER = "x-host-resolution";

export async function proxy(request: NextRequest) {
  const baseDomain = getSharePlatformDomain();
  const host = request.headers.get("host") || "";
  const hostWithoutPort = host.split(":")[0].toLowerCase();

  const requestHeaders = new Headers(request.headers);
  let tenantSlug: string | null = null;
  let workspaceId: string | null = null;
  let serviceType: string | null = null;
  let resolution: string | null = null;

  const customHost = needsCustomHostLookup(hostWithoutPort, baseDomain)
    ? await resolveWorkspaceHost(hostWithoutPort)
    : null;
  if (customHost?.found && customHost.resolution === "custom_hostname") {
    tenantSlug = customHost.slug || null;
    workspaceId = customHost.workspace_id || null;
    serviceType = customHost.service_type || null;
    resolution = "custom_hostname";
  } else if (baseDomain) {
    tenantSlug = parseTenantSubdomain(host, baseDomain);
    if (tenantSlug) {
      resolution = "platform_subdomain";
      const resolved = await resolveWorkspaceSlug(tenantSlug);
      if (resolved?.found && resolved.workspace_id) {
        workspaceId = resolved.workspace_id;
      }

      if (
        resolved?.redirect &&
        resolved.canonical_slug &&
        resolved.canonical_slug !== tenantSlug
      ) {
        const url = request.nextUrl.clone();
        const canonicalHost = `${resolved.canonical_slug}.${baseDomain}`;
        url.hostname = canonicalHost.split(":")[0];
        if (host.includes(":")) {
          url.port = host.split(":")[1];
        }
        return NextResponse.redirect(url, 308);
      }
    }
  }

  if (tenantSlug) requestHeaders.set(TENANT_HEADER, tenantSlug);
  if (workspaceId) requestHeaders.set(WORKSPACE_ID_HEADER, workspaceId);
  if (serviceType) requestHeaders.set(SERVICE_TYPE_HEADER, serviceType);
  if (resolution) requestHeaders.set(HOST_RESOLUTION_HEADER, resolution);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  if (tenantSlug) response.headers.set(TENANT_HEADER, tenantSlug);
  if (workspaceId) response.headers.set(WORKSPACE_ID_HEADER, workspaceId);
  if (serviceType) response.headers.set(SERVICE_TYPE_HEADER, serviceType);
  if (resolution) response.headers.set(HOST_RESOLUTION_HEADER, resolution);

  const pathname = request.nextUrl.pathname;
  if (isEmbeddablePath(pathname)) {
    const resource = parseEmbeddableResource(pathname);
    const frameAncestors = await resolveFrameAncestors({
      workspaceId,
      resource,
    });
    applyEmbeddableFrameHeaders(response, frameAncestors);
  } else {
    applyNonEmbeddableFrameHeaders(response);
  }

  return response;
}
