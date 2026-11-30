import { googleFontsStylesheetHref } from "./landing-google-fonts";
import { resolveBodyTypography, resolveTitleTypography, withTypographySize } from "./landing-section-typography";

describe("landing section typography sizes", () => {
  test("default heading keeps the layout size", () => {
    const title = resolveTitleTypography({});
    expect(title.className).not.toContain("lp-font-size");
    expect(title.sizeClassName).toBe("");
    expect(title.style).toBeUndefined();
  });

  test("heading size overrides conflicting block classes", () => {
    const title = resolveTitleTypography({ titleSize: "sm" });
    const applied = withTypographySize(
      title,
      "text-2xl font-semibold tracking-tight sm:text-[1.75rem] sm:!text-base",
    );
    expect(title.style).toMatchObject({ fontSize: "1.25rem", "--lp-font-size": "1.25rem" });
    expect(applied.className).toContain("lp-font-size");
    expect(applied.style).toMatchObject({ fontSize: "1.25rem" });
  });

  test("body size is distinct at every breakpoint", () => {
    const small = resolveBodyTypography({ bodySize: "sm" });
    const large = resolveBodyTypography({ bodySize: "lg" });
    expect(small.className).toContain("sm:text-sm");
    expect(small.className).toContain("lg:text-sm");
    expect(small.style?.fontSize).toBe("0.875rem");
    expect(large.style?.fontSize).toBe("1.125rem");
    expect(large.className).toContain("lp-font-size");
  });

  test("font, alignment, and weight apply without changing the default size", () => {
    const title = resolveTitleTypography({
      fontFamily: "Playfair Display",
      textAlign: "center",
      titleFontWeight: "bold",
    });
    expect(title.sizeClassName).toBe("");
    expect(title.style).toMatchObject({
      fontFamily: '"Playfair Display", serif',
      textAlign: "center",
      fontWeight: 700,
    });
    expect(title.style?.fontSize).toBeUndefined();
  });

  test("body weight stays independent of the heading weight", () => {
    const body = resolveBodyTypography({
      fontFamily: "Inter",
      textAlign: "left",
      titleFontWeight: "bold",
      bodyFontWeight: "regular",
    });
    expect(body.style).toMatchObject({
      fontFamily: '"Inter", sans-serif',
      textAlign: "left",
      fontWeight: 400,
    });
  });

  test("google font stylesheet only requests weights the family ships", () => {
    const href = googleFontsStylesheetHref(["Merriweather", "Inter", "Not A Font"]);
    expect(href).toContain("family=Merriweather:wght@400;700");
    expect(href).toContain("family=Inter:wght@400;500;600;700");
    expect(href).not.toContain("Not");
    expect(googleFontsStylesheetHref(["Geist", "Sora"])).toBe(
      "https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600;700&display=swap",
    );
  });

  test("hero headline size does not depend on the layout default", () => {
    const title = resolveTitleTypography(
      { titleSize: "xl" },
      { variant: "hero", heroLayoutSize: "text-[2.5rem] sm:text-[2.85rem]" },
    );
    expect(title.style?.fontSize).toBe("3.75rem");
    expect(title.className).not.toContain("text-[2.5rem]");
  });
});
