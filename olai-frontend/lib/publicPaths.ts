const PUBLIC_EXACT = new Set([
  "/login",
  "/signup",
  "/otp",
  "/forgot-password",
  "/verify-email",
  "/reset-password",
  "/workspace-scheduled-deletion",
  "/sentry-example-page",
  "/.well-known/assetlinks.json",
  "/.well-known/apple-app-site-association",
  "/api/well-known/assetlinks",
  "/api/well-known/apple-app-site-association",
]);

/** Routes that must work without authentication (share links, embeds, auth pages). */
export function isPublicPath(pathname: string): boolean {
  if (!pathname) return false;
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (pathname.startsWith("/api")) return true;
  // PostHog reverse proxy — must stay public so capture works on /login and logged-out pages
  if (pathname === "/ingest" || pathname.startsWith("/ingest/")) return true;
  if (pathname.startsWith("/auth/")) return true;
  if (pathname.startsWith("/invite/")) return true;
  if (pathname.startsWith("/e/")) return true;
  if (pathname.startsWith("/bc/")) return true;
  if (pathname.startsWith("/iq/")) return true;
  if (pathname.startsWith("/f/")) return true;
  if (pathname === "/favicon.ico" || pathname === "/favicon-32x32.png") {
    return true;
  }
  if (pathname.startsWith("/images/")) return true;
  // Icons and art for the JSON card designs, shown on public /bc/ cards
  if (pathname.startsWith("/business-card-templates/")) return true;
  // Self-hosted fonts, needed by public pages before sign-in
  if (pathname.startsWith("/fonts/")) return true;
  return false;
}

/** Public share page prefixes (for embed-friendly headers, etc.). */
export function isPublicSharePath(pathname: string): boolean {
  return (
    pathname.startsWith("/f/") ||
    pathname.startsWith("/bc/") ||
    pathname.startsWith("/e/")
  );
}
