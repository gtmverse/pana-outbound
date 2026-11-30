/**
 * Lightweight HTML pretty-printing + syntax highlighting helpers.
 *
 * Keep this small and dependency-free — used by the email template editor
 * (HTML mode) and the preview dialog (HTML source tab).
 */

const BLOCK_TAG =
  "p|div|h[1-6]|ul|ol|li|blockquote|pre|table|thead|tbody|tr|td|th|hr|section|header|footer|br";

/**
 * Format an HTML string with one block-level tag per line and no nesting
 * indentation. Email HTML doesn't benefit from deep indentation (and naive
 * indent-by-depth creates ugly cascading staircases when tiptap serializes
 * `<p>` and `</p>` onto different lines), so we keep everything flat.
 *
 * Inline markup inside a block (e.g. `<p>Hello <strong>world</strong></p>`)
 * is preserved on a single line — including spaces between adjacent inline tags.
 */
export function prettyPrintHtml(html: string): string {
  if (!html) return "";

  let s = String(html).trim();

  // Drop whitespace right after a block open so `<p>\n  <strong>` rejoins.
  s = s.replace(
    new RegExp(`<(${BLOCK_TAG})(\\s[^>]*)?>\\s+`, "gi"),
    "<$1$2>",
  );

  // Break only around block-level tags so `</a> <strong>` keeps its space.
  s = s.replace(new RegExp(`</(${BLOCK_TAG})>\\s*`, "gi"), "</$1>\n");
  s = s.replace(new RegExp(`\\s*<(${BLOCK_TAG})(\\s|>|/)`, "gi"), "\n<$1$2");

  return s
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/**
 * Escape `&`, `<`, `>` for safe embedding in a `dangerouslySetInnerHTML`
 * payload after we've added our own highlight `<span>` markers.
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Basic syntax highlighter that returns a string of HTML with inline
 * color `<span>`s around tag names, attribute names/values, comments and
 * template variables like `{event_name}`.
 *
 * Designed to render on a dark editor-style background.
 */
export function highlightHtmlSource(html: string): string {
  if (!html) return "";

  // Work off the escaped version so injected spans won't collide with
  // the user's own content.
  const escaped = escapeHtml(html);

  return (
    escaped
      // Comments: &lt;!-- ... --&gt;
      .replace(
        /(&lt;!--[\s\S]*?--&gt;)/g,
        '<span style="color:#6c7086;font-style:italic">$1</span>',
      )
      // Tags: &lt;/?tag ...attrs...&gt;
      .replace(
        /(&lt;\/?)([a-zA-Z][\w-]*)([^&]*?)(\/?&gt;)/g,
        (_match, open, tag, attrs, close) => {
          // Colorize attributes: name="value" or name='value' or name=value.
          const colorized = attrs.replace(
            /([a-zA-Z_:][\w:-]*)(=)(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;|[^\s]+)?/g,
            (_m: string, name: string, eq: string, val?: string) => {
              const namePart = `<span style="color:#f9e2af">${name}</span>`;
              if (!eq) return namePart;
              const valuePart = val
                ? `<span style="color:#a6e3a1">${val}</span>`
                : "";
              return `${namePart}<span style="color:#cdd6f4">${eq}</span>${valuePart}`;
            },
          );
          return (
            `<span style="color:#89dceb">${open}</span>` +
            `<span style="color:#cba6f7">${tag}</span>` +
            colorized +
            `<span style="color:#89dceb">${close}</span>`
          );
        },
      )
      // Template variables: {variable_name}
      .replace(
        /(\{[a-zA-Z_][\w]*\})/g,
        '<span style="color:#fab387;font-weight:600">$1</span>',
      )
  );
}
