import {
  isLandingHtml,
  sanitizeLandingHtml,
  serializeLandingCopy,
  toEditorHtml,
} from "./landing-rich-text";

describe("landing rich text", () => {
  it("keeps an unformatted paragraph as plain text", () => {
    expect(serializeLandingCopy("<p>Booth conversations</p>")).toBe("Booth conversations");
    expect(isLandingHtml("Booth conversations")).toBe(false);
  });

  it("keeps bold, line breaks, and safe links", () => {
    const stored = serializeLandingCopy("<p>Meet <strong>Sam</strong></p><p>Tuesday</p>");
    expect(stored).toBe("Meet <strong>Sam</strong><br>Tuesday");
    expect(toEditorHtml(stored)).toBe("<p>Meet <strong>Sam</strong><br>Tuesday</p>");
    expect(sanitizeLandingHtml(`${stored}<script>alert(1)</script>`)).toBe(
      "Meet <strong>Sam</strong><br>Tuesday",
    );
    expect(sanitizeLandingHtml('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeLandingHtml('<a href="https://example.com">x</a>')).toContain(
      'href="https://example.com"',
    );
  });
});
