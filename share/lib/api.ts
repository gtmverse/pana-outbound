const DEFAULT_API_URL = "http://localhost:8000/api";

/** Backend API base URL (includes /api suffix). */
export function getApiBaseUrl(): string {
  if (typeof window === "undefined") {
    const serverUrl = (
      process.env.API_URL ||
      process.env.SHARE_API_URL ||
      ""
    ).trim();
    if (serverUrl) return serverUrl.replace(/\/$/, "");
  }
  return (
    process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL
  ).replace(/\/$/, "");
}

export const API_URL = getApiBaseUrl();

/** Canonical public origin for share links and QR codes (no trailing slash). */
export function getShareOrigin(fallback = ""): string {
  const fromEnv = (
    process.env.NEXT_PUBLIC_SHARE_DOMAIN ||
    process.env.NEXT_PUBLIC_APP_DOMAIN ||
    ""
  ).replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin.replace(/\/$/, "");
  }
  return fallback;
}
