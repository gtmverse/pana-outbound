/**
 * PostHog is production-only.
 * - Production host: events.pana.space → enabled
 * - Staging (mathiverse.gridapps.in) / local → disabled
 *
 * IMPORTANT: Do not rely on VERCEL_ENV alone in client bundles — Next only
 * exposes NEXT_PUBLIC_* vars to the browser. Use hostname at runtime.
 *
 * Override: NEXT_PUBLIC_POSTHOG_ENABLED=true|false
 */
const PRODUCTION_HOSTS = new Set(["events.pana.space"]);
const EXCLUDED_EMAIL_DOMAINS = new Set(["mathiverse.com"]);

/** True when this person should never send PostHog events. */
export function isExcludedAnalyticsEmail(email) {
  if (typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  if (at === -1 || at === normalized.length - 1) return false;
  return EXCLUDED_EMAIL_DOMAINS.has(normalized.slice(at + 1));
}

export function isPostHogEnabled() {
  const explicit = (process.env.NEXT_PUBLIC_POSTHOG_ENABLED || "")
    .trim()
    .toLowerCase();
  if (explicit === "false" || explicit === "0" || explicit === "no") {
    return false;
  }
  if (explicit === "true" || explicit === "1" || explicit === "yes") {
    return true;
  }

  // Browser: trust the real host (works even when VERCEL_ENV is stripped)
  if (typeof window !== "undefined") {
    return PRODUCTION_HOSTS.has(window.location.hostname);
  }

  const appEnv = (
    process.env.NEXT_PUBLIC_APP_ENV ||
    process.env.APP_ENV ||
    ""
  )
    .trim()
    .toLowerCase();
  if (appEnv === "production" || appEnv === "prod") return true;
  if (appEnv === "development" || appEnv === "dev" || appEnv === "staging") {
    return false;
  }

  if (process.env.VERCEL_ENV === "production") return true;

  return false;
}
