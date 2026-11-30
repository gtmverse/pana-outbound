/** Validate user-controlled redirect URLs (http/https only). */
export function isValidRedirect(url: string): boolean {
  if (!url || typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    return ["http:", "https:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

/** Alias for external links (same rules as redirect URLs). */
export const isSafeHttpUrl = isValidRedirect;

/** postMessage type — must match share/public/embed.js */
export const FORM_EMBED_REDIRECT_MESSAGE = "mathiverse_form_redirect";

/** Message namespace — must match share/public/embed.js */
export const FORM_EMBED_SCRIPT_SOURCE = "mathiverse_embed";

function isEmbeddedInFrame(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Navigate the current tab (or host page when embedded) without leaving history entry. */
export function navigateSameTab(url: string): void {
  const trimmed = url.trim();
  if (!isValidRedirect(trimmed)) return;

  if (!isEmbeddedInFrame()) {
    window.location.replace(trimmed);
    return;
  }

  try {
    if (window.top && window.top !== window) {
      window.top.location.replace(trimmed);
      return;
    }
  } catch {
    /* cross-origin — ask host page via embed bridge */
  }

  try {
    window.parent.postMessage(
      {
        type: FORM_EMBED_REDIRECT_MESSAGE,
        source: FORM_EMBED_SCRIPT_SOURCE,
        url: trimmed,
      },
      "*",
    );
  } catch {
    window.location.replace(trimmed);
  }
}

export function redirectIfValid(url: string | undefined | null, delayMs = 2000): void {
  if (!url || !isValidRedirect(url)) return;
  setTimeout(() => navigateSameTab(url), delayMs);
}

/** Open a user-controlled external URL in a new tab if http/https. */
export function openExternalUrlIfValid(url: string | undefined | null): boolean {
  if (!url || !isValidRedirect(url)) return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

/** Safe href for user-controlled anchor tags; undefined when invalid. */
export function safeHttpHref(url: string | undefined | null): string | undefined {
  if (!url || !isValidRedirect(url)) return undefined;
  return url.trim();
}
