const MARK_TAGS = "strong|b|em|i|s|strike|u|a|br";

export function isLandingHtml(value: string): boolean {
  return new RegExp(`</?(?:${MARK_TAGS})\\b`, "i").test(value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Turn editor HTML into the value we store. Plain paragraphs stay plain text. */
export function serializeLandingCopy(html: string): string {
  let text = html.replace(/\u00a0/g, " ").trim();
  text = text.replace(/<\/p>\s*<p[^>]*>/gi, "<br>");
  text = text.replace(/^<p[^>]*>/i, "").replace(/<\/p>$/i, "");
  text = text.replace(/<br\s*\/?>/gi, "<br>");
  if (!text.replace(/<br>/gi, "").trim()) return "";
  if (!isLandingHtml(text)) {
    return decodeHtml(text.replace(/<br>/gi, "\n")).replace(/\n+$/g, "");
  }
  return text;
}

export function toEditorHtml(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  if (isLandingHtml(raw)) {
    return /^<p[\s>]/i.test(raw) ? raw : `<p>${raw}</p>`;
  }
  return `<p>${escapeHtml(raw).replace(/\n/g, "<br>")}</p>`;
}

const ALLOWED_TAGS = new Set(["strong", "b", "em", "i", "s", "strike", "u", "a", "br"]);

function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (/^(https?:|mailto:|tel:)/i.test(href)) return href;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  return null;
}

/** Allow only the marks the basic editor can produce. */
export function sanitizeLandingHtml(html: string): string {
  const withoutBlocks = html.replace(
    /<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    "",
  );
  return withoutBlocks.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (full, tag: string, attrs: string) => {
    const name = tag.toLowerCase();
    if (!ALLOWED_TAGS.has(name)) return "";
    if (full.startsWith("</")) return name === "br" ? "" : `</${name}>`;
    if (name === "br") return "<br>";
    if (name !== "a") return `<${name}>`;
    const hrefMatch = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = safeHref(hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || "");
    if (!href) return "<a>";
    return `<a href="${href.replace(/"/g, "%22")}" rel="noopener noreferrer" target="_blank">`;
  });
}

/** Renders stored description copy. Plain text stays text; marks render inline. */
export function LandingCopyInline({ value }: { value: unknown }) {
  const raw = value == null ? "" : String(value);
  if (!isLandingHtml(raw)) return <>{raw}</>;
  return (
    <span
      className="[&_a]:underline [&_a]:underline-offset-2"
      dangerouslySetInnerHTML={{ __html: sanitizeLandingHtml(raw) }}
    />
  );
}
