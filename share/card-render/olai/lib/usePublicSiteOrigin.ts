// Vendored from olai-frontend/lib/usePublicSiteOrigin.ts by scripts/sync-card-render.sh — do not edit here.
import { useEffect, useState } from "react";
import {
  getAppOrigin,
  getSharePlatformOrigin,
  normalizePublicOrigin,
} from "@/card-render/olai/lib/publicBaseDomain";

function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/**
 * Public origin for QR / share URLs.
 * Prefer share app → main app → (after mount) window origin.
 * Always returns an absolute origin with scheme when non-empty.
 */
function resolvePublicSiteOrigin(mounted: boolean): string {
  const share = getSharePlatformOrigin();
  if (share) return share;

  const app = getAppOrigin();
  if (app) return app;

  if (!mounted) return "";
  if (typeof window === "undefined") return "";
  return normalizePublicOrigin(window.location.origin);
}

/**
 * Public site origin for QR / share URLs. Avoids SSR vs client hydration
 * mismatches from reading `window` on first paint: env wins; otherwise empty
 * until mounted, then `window.location.origin`.
 */
export function usePublicSiteOrigin(): string {
  const mounted = useMounted();
  return resolvePublicSiteOrigin(mounted);
}

/**
 * Full URL encoded in the QR for `/bc/{uuid}`. Returns empty when there is no
 * card id or origin yet (avoids SSR hydration mismatch).
 */
export function qrValueForCardId(
  cardId: string | undefined,
  origin: string,
): string {
  const id = (cardId || "").trim();
  if (!id) return "";
  const o = normalizePublicOrigin(origin);
  if (!o) return "";
  return `${o}/bc/${id}`;
}

/** QR payload URL — empty until public origin is known (avoids SSR hydration mismatch). */
export function useQrValueForCard(cardId: string | undefined): string {
  const mounted = useMounted();
  const origin = resolvePublicSiteOrigin(mounted);
  const resolvedId = (cardId || "").trim() || "preview";
  return qrValueForCardId(resolvedId, origin);
}
