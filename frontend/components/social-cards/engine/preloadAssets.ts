const GOOGLE_FONT_FAMILIES: Record<string, string> = {
  serif: "Playfair+Display",
  display: "Syne",
  mono: "JetBrains+Mono",
  sans: "Inter",
};

const loadedFontLinks = new Set<string>();

/** Inject Google Font link for export when custom fontFamily is used. */
export async function preloadFonts(fontFamilies: string[]): Promise<void> {
  const links: string[] = [];
  for (const raw of fontFamilies) {
    const key = raw.trim().toLowerCase();
    const family = GOOGLE_FONT_FAMILIES[key];
    if (!family || loadedFontLinks.has(family)) continue;
    loadedFontLinks.add(family);
    links.push(
      `https://fonts.googleapis.com/css2?family=${family}:wght@400;700;800&display=swap`,
    );
  }
  await Promise.all(
    links.map(
      (href) =>
        new Promise<void>((resolve) => {
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = href;
          link.onload = () => resolve();
          link.onerror = () => resolve();
          document.head.appendChild(link);
        }),
    ),
  );
  if (links.length) {
    await new Promise((r) => setTimeout(r, 300));
  }
}

function collectUrls(node: HTMLElement): string[] {
  const urls = new Set<string>();
  const walk = (el: Element) => {
    const htmlEl = el as HTMLElement;
    const bg = htmlEl.style?.backgroundImage || "";
    const m = bg.match(/url\(["']?([^"')]+)["']?\)/);
    if (m?.[1]) urls.add(m[1]);
    if (htmlEl.tagName === "IMG") {
      const src = (htmlEl as HTMLImageElement).src;
      if (src) urls.add(src);
    }
    el.querySelectorAll("*").forEach(walk);
  };
  walk(node);
  return [...urls];
}

/** Wait for background images and img tags inside export root. */
export async function preloadCompositionAssets(node: HTMLElement): Promise<void> {
  const urls = collectUrls(node).filter((u) => u && !u.startsWith("data:"));
  await Promise.all(
    urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = url;
        }),
    ),
  );
}

export function collectFontFamiliesFromComposition(
  composition: { theme?: { fontFamily?: string }; tree?: unknown },
): string[] {
  const families = new Set<string>();
  if (composition.theme?.fontFamily) {
    families.add(composition.theme.fontFamily);
  }
  const walk = (node: { props?: Record<string, unknown>; children?: unknown[] }) => {
    const ff = node.props?.fontFamily;
    if (typeof ff === "string") families.add(ff);
    node.children?.forEach((c) => walk(c as typeof node));
  };
  if (composition.tree) walk(composition.tree as { props?: Record<string, unknown>; children?: unknown[] });
  return [...families];
}
