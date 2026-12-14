import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { isPublicPath } from "@/lib/publicPaths";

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
  if (parts[0] === "w") return null;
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

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Next.js client navigations and static assets — skip auth middleware work.
  if (pathname.startsWith("/_next/")) {
    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    return withOptionalNonceCsp(
      request,
      NextResponse.next(),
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
    NextResponse.next(),
  );
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|_next/data|favicon.ico|monitoring|ingest).*)",
  ],
};
