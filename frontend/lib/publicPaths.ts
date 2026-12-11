const PUBLIC_EXACT = new Set([
  "/login",
  "/signup",
  "/otp",
  "/forgot-password",
  "/verify-email",
  "/reset-password",
  "/workspace-scheduled-deletion",
  "/sentry-example-page",
]);

/** Routes that must work without authentication (auth pages, invites, static assets). */
export function isPublicPath(pathname: string): boolean {
  if (!pathname) return false;
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (pathname.startsWith("/api")) return true;
  // PostHog reverse proxy — must stay public so capture works on /login and logged-out pages
  if (pathname === "/ingest" || pathname.startsWith("/ingest/")) return true;
  if (pathname.startsWith("/auth/")) return true;
  if (pathname.startsWith("/invite/")) return true;
  if (pathname === "/favicon.ico" || pathname === "/favicon-32x32.png") {
    return true;
  }
  if (pathname.startsWith("/images/")) return true;
  // Self-hosted fonts, needed by public pages before sign-in
  if (pathname.startsWith("/fonts/")) return true;
  return false;
}
