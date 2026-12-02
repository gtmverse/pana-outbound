import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { isPublicPath } from "@/lib/publicPaths";
import { getPublicBaseDomain } from "@/lib/publicBaseDomain";
import { parseTenantSubdomain, resolveWorkspaceSlug } from "@/lib/subdomain";

const { applyRequestCsp } = require("./security/csp-nonce");

function withOptionalNonceCsp(
  request: NextRequest,
  response: NextResponse,
  frameAncestors = "'self'",
): NextResponse {
  const useNonce = ["1", "true", "yes"].includes(
    (process.env.CSP_USE_NONCE || "").trim().toLowerCase(),
  );
  if (!useNonce) return response;
  return applyRequestCsp(response, request, {
    frameAncestors,
    useNonce: true,
  }) as NextResponse;
}

const secret = process.env.NEXTAUTH_SECRET;

if (!secret) {
  throw new Error("NEXTAUTH_SECRET environment variable is required");
}

const PUBLIC_BASE_DOMAIN = getPublicBaseDomain();

/** Mobile deep-link verification files — cache at the edge. */
const PUBLIC_WELL_KNOWN = new Set([
  "/.well-known/assetlinks.json",
  "/.well-known/apple-app-site-association",
  "/api/well-known/assetlinks",
  "/api/well-known/apple-app-site-association",
]);

function withWellKnownCache(
  request: NextRequest,
  response: NextResponse,
): NextResponse {
  if (PUBLIC_WELL_KNOWN.has(request.nextUrl.pathname)) {
    response.headers.set(
      "Cache-Control",
      "public, max-age=3600, s-maxage=3600",
    );
  }
  return response;
}

/** Workspace ids are UUIDs in this app; avoids rewriting /login etc. */
const WS_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function secureCookieForRequest(request: NextRequest): boolean {
  if (process.env.NEXTAUTH_FORCE_INSECURE_COOKIE === "true") {
    return false;
  }
  return request.nextUrl.protocol === "https:";
}

async function readSessionToken(request: NextRequest) {
  const preferSecure = secureCookieForRequest(request);
  if (!preferSecure) {
    return getToken({
      req: request,
      secret,
      secureCookie: false,
    });
  }

  const token = await getToken({
    req: request,
    secret,
    secureCookie: true,
  });
  if (token) return token;

  return getToken({
    req: request,
    secret,
    secureCookie: false,
  });
}

function legacyWorkspacePrefixRedirect(
  pathname: string,
  request: NextRequest,
): NextResponse | null {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  if (parts[0] === "events" || parts[0] === "w") return null;
  if (!WS_ID_RE.test(parts[0])) return null;
  const ws = parts[0];
  const rest = parts.slice(1);
  const url = request.nextUrl.clone();
  if (rest.length === 0) {
    url.pathname = `/w/${ws}/home`;
  } else {
    url.pathname = `/w/${ws}/${rest.join("/")}`;
  }
  return NextResponse.redirect(url);
}

function workspaceNotFoundResponse(): NextResponse {
  return new NextResponse("Workspace not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Next.js client navigations and static assets — skip auth middleware work.
  if (pathname.startsWith("/_next/")) {
    return NextResponse.next();
  }

  const isEmbedPath =
    pathname.startsWith("/f/") || pathname.startsWith("/bc/");
  const embedFrameAncestors = "'self' https:";

  const host = request.headers.get("host") || "";
  const tenantSlug = parseTenantSubdomain(host, PUBLIC_BASE_DOMAIN);

  if (tenantSlug) {
    const resolved = await resolveWorkspaceSlug(tenantSlug);
    if (!resolved?.found) {
      return workspaceNotFoundResponse();
    }

    if (
      resolved.redirect &&
      resolved.canonical_slug &&
      resolved.canonical_slug !== tenantSlug
    ) {
      const url = request.nextUrl.clone();
      const [, port] = host.split(":");
      const baseHost = PUBLIC_BASE_DOMAIN.split(":")[0];
      url.hostname = `${resolved.canonical_slug}.${baseHost}`;
      if (port) url.port = port;
      return NextResponse.redirect(url, 301);
    }

    if (isPublicPath(pathname)) {
      return withOptionalNonceCsp(
        request,
        withWellKnownCache(request, NextResponse.next()),
        isEmbedPath ? embedFrameAncestors : "'self'",
      );
    }

    return workspaceNotFoundResponse();
  }

  if (isPublicPath(pathname)) {
    return withOptionalNonceCsp(
      request,
      withWellKnownCache(request, NextResponse.next()),
      isEmbedPath ? embedFrameAncestors : "'self'",
    );
  }

  const token = await readSessionToken(request);

  const invalid =
    !token ||
    (token as { error?: string }).error === "RefreshAccessTokenError";

  if (invalid) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  const legacy = legacyWorkspacePrefixRedirect(pathname, request);
  if (legacy) {
    return withOptionalNonceCsp(request, legacy);
  }

  return withOptionalNonceCsp(
    request,
    withWellKnownCache(request, NextResponse.next()),
  );
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|_next/data|favicon.ico|monitoring|ingest).*)",
    "/.well-known/assetlinks.json",
    "/.well-known/apple-app-site-association",
    "/api/well-known/assetlinks",
    "/api/well-known/apple-app-site-association",
  ],
};
