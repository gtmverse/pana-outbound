import DOMPurify from "isomorphic-dompurify";

const UGC_TAGS = [
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
];

const UGC_ATTR = [
  "href",
  "title",
  "target",
  "rel",
  "src",
  "alt",
  "width",
  "height",
  "class",
  "style",
  "colspan",
  "rowspan",
  "align",
];

/** Sanitize workspace-authored HTML before rendering in the DOM (Phase 3). */
export function sanitizeHtml(
  html: string,
  profile: "ugc" | "email-preview" = "ugc",
): string {
  if (!html) return "";

  const config =
    profile === "email-preview"
      ? {
          ALLOWED_TAGS: [...UGC_TAGS, "style"],
          ALLOWED_ATTR: UGC_ATTR,
          ALLOW_DATA_ATTR: false,
        }
      : {
          ALLOWED_TAGS: UGC_TAGS,
          ALLOWED_ATTR: UGC_ATTR,
          ALLOW_DATA_ATTR: false,
        };

  return DOMPurify.sanitize(html, config);
}
