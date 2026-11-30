import { workspacePath } from "@/lib/workspacePath";
import { normalizePublicOrigin } from "@/lib/publicBaseDomain";
import { getPublicShareUrl } from "@/lib/publicShareUrl";
import type { WorkspacePublicHost } from "@/lib/publicHosts";

/**
 * Ensure a share/QR URL is absolute with a scheme so camera scanners treat it
 * as a link. Hostnames without scheme get https:// (http:// for localhost).
 */
export function ensureAbsolutePublicUrl(url: string): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;

  const slash = trimmed.indexOf("/");
  if (slash === -1) {
    return normalizePublicOrigin(trimmed);
  }
  const origin = normalizePublicOrigin(trimmed.slice(0, slash));
  return origin ? `${origin}${trimmed.slice(slash)}` : trimmed;
}

/**
 * Resolves the URL encoded in QR codes and share UI.
 *
 * Prefer share-app / custom-host public URLs for cards; fall back to a
 * scheme-normalized origin only for the workspace cards page (no card yet).
 */
export function getEffectiveShareUrl(options: {
  cardId?: string | null;
  /** When set, public link is `/bc/{publicSlug}` (short URL). */
  publicSlug?: string | null;
  workspaceId?: string | null;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  publicOrigin: string;
  shareUrlOverride?: string | null;
  publicHosts?: WorkspacePublicHost[] | null;
}): string {
  const {
    cardId,
    publicSlug,
    workspaceId,
    workspaceSlug,
    subdomainEnabled,
    publicOrigin,
    shareUrlOverride,
    publicHosts,
  } = options;

  const override = shareUrlOverride?.trim();
  if (override) {
    if (/^https?:\/\//i.test(override)) return override;
    if (override.startsWith("/")) {
      const o = normalizePublicOrigin(publicOrigin);
      return o ? `${o}${override}` : override;
    }
    return ensureAbsolutePublicUrl(override);
  }

  const slug = (publicSlug || "").trim();
  const shareId = slug || (cardId ? String(cardId) : "");
  if (shareId) {
    return getPublicShareUrl({
      workspaceSlug,
      subdomainEnabled,
      type: "bc",
      id: shareId,
      publicHosts,
    });
  }

  const o = normalizePublicOrigin(publicOrigin);
  if (workspaceId && o) {
    return `${o}${workspacePath(workspaceId, "/business-cards")}`;
  }
  return "";
}
