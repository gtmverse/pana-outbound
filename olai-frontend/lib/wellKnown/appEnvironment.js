/**
 * Resolves deployment environment for mobile deep-link config.
 * - APP_ENV=production|development (explicit override)
 * - VERCEL_ENV=production on Vercel production deploys
 * - otherwise development (local, preview, staging)
 */
export function getAppEnvironment() {
  const explicit = (process.env.APP_ENV || "").trim().toLowerCase();
  if (explicit === "production" || explicit === "prod") return "production";
  if (explicit === "development" || explicit === "dev") return "development";
  if (process.env.VERCEL_ENV === "production") return "production";
  return "development";
}
