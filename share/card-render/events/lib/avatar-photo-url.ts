// Vendored from frontend/lib/avatar-photo-url.ts by scripts/sync-card-render.sh — do not edit here.
/**
 * ui-avatars.com responses can send duplicate Access-Control-Allow-Origin headers.
 * With crossOrigin="anonymous" on <img>, the browser rejects them — treat as no photo
 * and use initials (UserAvatar / CardTemplateAvatar) instead.
 */
export function isUiAvatarsUrl(url: string | null | undefined): boolean {
  if (url == null || typeof url !== "string") return false;
  return url.trim().toLowerCase().includes("ui-avatars.com");
}

function isLocalDevHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

/** Upgrade http API media URLs so HTTPS pages can load them. */
function upgradeInsecureMediaUrl(url: string): string {
  if (!url.startsWith("http://")) {
    return url;
  }
  try {
    const { hostname } = new URL(url);
    if (isLocalDevHost(hostname)) {
      return url;
    }
  } catch {
    // fall through to upgrade
  }
  return `https://${url.slice("http://".length)}`;
}

/** LinkedIn CDN blocks hotlinking from the app origin — never use as <img src>. */
export function isLinkedInCdnPhotoUrl(url: string | null | undefined): boolean {
  if (url == null || typeof url !== "string") return false;
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    return (
      host === "licdn.com" ||
      host.endsWith(".licdn.com") ||
      host === "linkedin.com" ||
      host.endsWith(".linkedin.com")
    );
  } catch {
    return false;
  }
}

/** URL safe to load in <img> for member/card photos, or null to show initials fallback. */
export function avatarPhotoSrcForDisplay(
  url: string | null | undefined,
): string | null {
  if (url == null || typeof url !== "string") return null;
  const t = upgradeInsecureMediaUrl(url.trim());
  if (!t || isUiAvatarsUrl(t) || isLinkedInCdnPhotoUrl(t)) return null;
  return t;
}
