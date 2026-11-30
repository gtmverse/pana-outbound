import { getMiddlewareApiBaseUrl } from "./subdomain";
// Local copy of repo-root security/csp.js — proxy edge bundle cannot import outside share/.
import { buildCspPolicy, resolveCspMode } from "./csp";

const EMBEDDABLE_PATH = /^\/(f|e|bc)\/([^/?#]+)/;

export type EmbeddableResource = {
  type: "form" | "event" | "business_card";
  id: string;
};

export function isEmbeddablePath(pathname: string): boolean {
  return EMBEDDABLE_PATH.test(pathname);
}

export function parseEmbeddableResource(pathname: string): EmbeddableResource | null {
  const match = pathname.match(EMBEDDABLE_PATH);
  if (!match) return null;

  const segment = match[1];
  const id = decodeURIComponent(match[2] || "").trim();
  if (!id) return null;

  if (segment === "f") return { type: "form", id };
  if (segment === "e") return { type: "event", id };
  if (segment === "bc") return { type: "business_card", id };
  return null;
}

type EmbedOriginsResponse = {
  found?: boolean;
  frame_ancestors?: string;
  permissive?: boolean;
};

/** Open embed policy — any site may iframe public forms/events/cards. */
function permissiveEmbedDefault(): boolean {
  const raw = (process.env.SHARE_EMBED_PERMISSIVE_DEFAULT || "true")
    .trim()
    .toLowerCase();
  return raw !== "0" && raw !== "false" && raw !== "no";
}

const DEFAULT_FRAME_ANCESTORS = permissiveEmbedDefault()
  ? "*"
  : "'self' https:";
const ORIGINS_CACHE = new Map<string, { value: string; expiresAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function cacheKey(parts: Record<string, string | null | undefined>): string {
  return JSON.stringify(parts);
}

export async function resolveFrameAncestors(opts: {
  workspaceId?: string | null;
  resource?: EmbeddableResource | null;
}): Promise<string> {
  const key = cacheKey({
    workspaceId: opts.workspaceId || null,
    type: opts.resource?.type || null,
    id: opts.resource?.id || null,
  });

  const cached = ORIGINS_CACHE.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const params = new URLSearchParams();
  if (opts.workspaceId) {
    params.set("workspace_id", opts.workspaceId);
  } else if (opts.resource) {
    if (opts.resource.type === "form") params.set("form_id", opts.resource.id);
    if (opts.resource.type === "event") params.set("event_id", opts.resource.id);
    if (opts.resource.type === "business_card") {
      params.set("business_card_id", opts.resource.id);
    }
  } else {
    return DEFAULT_FRAME_ANCESTORS;
  }

  const apiBase = getMiddlewareApiBaseUrl();
  const url = `${apiBase}/public/workspaces/embed-origins/?${params.toString()}`;

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      return DEFAULT_FRAME_ANCESTORS;
    }
    const data = (await res.json()) as EmbedOriginsResponse;
    const directive =
      typeof data.frame_ancestors === "string" && data.frame_ancestors.trim()
        ? data.frame_ancestors.trim()
        : DEFAULT_FRAME_ANCESTORS;

    ORIGINS_CACHE.set(key, { value: directive, expiresAt: Date.now() + CACHE_TTL_MS });
    return directive;
  } catch {
    return DEFAULT_FRAME_ANCESTORS;
  }
}

export function applyEmbeddableFrameHeaders(
  response: Response,
  frameAncestors: string,
): void {
  response.headers.delete("X-Frame-Options");
  const policy = buildCspPolicy({ frameAncestors });
  const mode = resolveCspMode();

  if (mode === "enforce" || mode === "both") {
    response.headers.set("Content-Security-Policy", policy);
  } else {
    response.headers.delete("Content-Security-Policy");
  }
  if (mode === "report-only" || mode === "both") {
    response.headers.set("Content-Security-Policy-Report-Only", policy);
  } else {
    response.headers.delete("Content-Security-Policy-Report-Only");
  }
}

export function applyNonEmbeddableFrameHeaders(response: Response): void {
  response.headers.set("X-Frame-Options", "DENY");
}
