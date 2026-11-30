import { getSharePlatformOrigin } from "./publicBaseDomain";

export const FORM_EMBED_SCRIPT_PATH = "/embed.js";
export const FORM_EMBED_IFRAME_ATTR = "data-mathiverse-form";

/** Message namespace — must match share/public/embed.js */
export const FORM_EMBED_SCRIPT_SOURCE = "mathiverse_embed";

type EmbedScriptUrlOpts = {
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
};

/** Canonical URL for the hosted embed bridge script (share / public app origin). */
export function getFormEmbedScriptUrl(opts: EmbedScriptUrlOpts = {}): string {
  const envOverride = (
    process.env.NEXT_PUBLIC_FORM_EMBED_SCRIPT_URL || ""
  ).trim();
  if (envOverride) return envOverride.replace(/\/$/, "");

  const shareOrigin = getSharePlatformOrigin();
  if (shareOrigin) {
    return `${shareOrigin}${FORM_EMBED_SCRIPT_PATH}`;
  }

  if (typeof window !== "undefined") {
    return `${window.location.origin.replace(/\/$/, "")}${FORM_EMBED_SCRIPT_PATH}`;
  }

  return "";
}

export function buildFormEmbedCode(
  embedUrl: string,
  scriptUrl: string,
  opts: { iframeTitle?: string; iframeHeight?: number } = {},
): string {
  const title = opts.iframeTitle || "Registration form";
  const height = opts.iframeHeight ?? 600;

  return [
    `<!-- Mathiverse: include the script once per page (even with multiple forms) -->`,
    `<script src="${scriptUrl}" async></script>`,
    `<iframe src="${embedUrl}" width="100%" height="${height}" frameborder="0" title="${title}" ${FORM_EMBED_IFRAME_ATTR}="embed"></iframe>`,
  ].join("\n");
}

/** Form id from /f/{id} path (client-only). */
export function getPublicFormIdFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const match = window.location.pathname.match(/\/f\/([^/?#]+)/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}
