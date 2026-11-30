// Vendored from olai-frontend/lib/is-next-image-url.ts by scripts/sync-card-render.sh — do not edit here.
/** True when Next.js Image can optimize this remote URL. */
export function isNextImageOptimizable(
  url: string | null | undefined,
): boolean {
  if (!url) return false;
  try {
    const { hostname, protocol } = new URL(url);
    if (protocol !== "https:") return false;
    return (
      hostname.endsWith(".amazonaws.com") || hostname.endsWith(".supabase.co")
    );
  } catch {
    return false;
  }
}
