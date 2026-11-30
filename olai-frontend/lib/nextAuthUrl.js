/**
 * Resolve and normalize the canonical app origin for NextAuth.
 * Google OAuth redirect URI: {origin}/api/auth/callback/google
 */

export function normalizeAppOrigin(raw) {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";

  let value = trimmed.replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }

  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

/** Preferred NextAuth base URL (no trailing slash). */
export function resolveNextAuthUrl() {
  const fromEnv = normalizeAppOrigin(process.env.NEXTAUTH_URL);
  if (fromEnv) return fromEnv;

  const fromAppDomain = normalizeAppOrigin(process.env.NEXT_PUBLIC_APP_DOMAIN);
  if (fromAppDomain) return fromAppDomain;

  const vercelHost = (process.env.VERCEL_URL || "").trim().replace(/\/+$/, "");
  if (vercelHost) return `https://${vercelHost}`;

  return "http://localhost:3000";
}

/** NextAuth Google OAuth callback — must match Google Cloud Console exactly. */
export function googleOAuthCallbackUrl(origin = resolveNextAuthUrl()) {
  return `${normalizeAppOrigin(origin)}/api/auth/callback/google`;
}

/** Set NEXTAUTH_URL once per process (strip trailing slash, infer from APP_DOMAIN). */
export function ensureNextAuthUrlEnv() {
  process.env.NEXTAUTH_URL = resolveNextAuthUrl();
}
