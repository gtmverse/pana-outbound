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

  test("hero headline size does not depend on the layout default", () => {
    const title = resolveTitleTypography(
      { titleSize: "xl" },
      { variant: "hero", heroLayoutSize: "text-[2.5rem] sm:text-[2.85rem]" },
    );
    expect(title.style?.fontSize).toBe("3.75rem");
    expect(title.className).not.toContain("text-[2.5rem]");
  });
});
