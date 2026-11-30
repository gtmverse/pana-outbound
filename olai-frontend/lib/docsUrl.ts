const DEFAULT_DOCS_BASE = "https://docs.events.pana.space";

function normalizeDocsBase(raw: string): string {
  let base = raw.trim() || DEFAULT_DOCS_BASE;
  // Fix accidental double protocol (e.g. env value pasted with https:// twice)
  base = base.replace(/^https?:\/\/https?:\/\//i, "https://");
  return base.replace(/\/+$/, "");
}

/** Public helpdocs origin (no trailing slash). Override with NEXT_PUBLIC_HELP_URL. */
export const DOCS_BASE_URL = normalizeDocsBase(
  process.env.NEXT_PUBLIC_HELP_URL ||
    process.env.NEXT_PUBLIC_FEEDBACK_URL ||
    DEFAULT_DOCS_BASE,
);

/**
 * Build a helpdocs URL under `/events/…`.
 * @param path e.g. `guides/integrations/overview` or `/events/api/intro`
 */
export function docsUrl(path = ""): string {
  const trimmed = path.trim();
  if (!trimmed) return DOCS_BASE_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  let pathname = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  // Legacy `/docs/…` links → current `/events/…` route base
  if (pathname.startsWith("/docs/")) {
    pathname = `/events${pathname.slice("/docs".length)}`;
  } else if (!pathname.startsWith("/events/")) {
    pathname = `/events${pathname}`;
  }
  return `${DOCS_BASE_URL}${pathname}`;
}
