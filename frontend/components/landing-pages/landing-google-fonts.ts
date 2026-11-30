/**
 * Fonts for landing-page blocks.
 * Geist is the app font (self-hosted). Inter, Poppins, Sora, and Playfair Display
 * are already used in the product and load from the Google Fonts CSS API, as do the rest.
 * Weights are ones each Google family actually ships.
 */
export const LANDING_GOOGLE_FONTS: ReadonlyArray<{
  id: string;
  label: string;
  weights: readonly number[];
  source?: "local";
}> = [
  { id: "Geist", label: "Geist", weights: [400, 500, 600, 700], source: "local" },
  { id: "Inter", label: "Inter", weights: [400, 500, 600, 700] },
  { id: "Poppins", label: "Poppins", weights: [400, 500, 600, 700] },
  { id: "Sora", label: "Sora", weights: [400, 500, 600, 700] },
  { id: "Playfair Display", label: "Playfair Display", weights: [400, 500, 600, 700] },
  { id: "Roboto", label: "Roboto", weights: [400, 500, 700] },
  { id: "Open Sans", label: "Open Sans", weights: [400, 500, 600, 700] },
  { id: "Lato", label: "Lato", weights: [400, 700] },
  { id: "Montserrat", label: "Montserrat", weights: [400, 500, 600, 700] },
  { id: "Nunito", label: "Nunito", weights: [400, 500, 600, 700] },
  { id: "Raleway", label: "Raleway", weights: [400, 500, 600, 700] },
  { id: "Work Sans", label: "Work Sans", weights: [400, 500, 600, 700] },
  { id: "DM Sans", label: "DM Sans", weights: [400, 500, 600, 700] },
  { id: "Outfit", label: "Outfit", weights: [400, 500, 600, 700] },
  { id: "Manrope", label: "Manrope", weights: [400, 500, 600, 700] },
  { id: "Plus Jakarta Sans", label: "Plus Jakarta Sans", weights: [400, 500, 600, 700] },
  { id: "Figtree", label: "Figtree", weights: [400, 500, 600, 700] },
  { id: "Rubik", label: "Rubik", weights: [400, 500, 600, 700] },
  { id: "Mulish", label: "Mulish", weights: [400, 500, 600, 700] },
  { id: "Karla", label: "Karla", weights: [400, 500, 600, 700] },
  { id: "Source Sans 3", label: "Source Sans 3", weights: [400, 500, 600, 700] },
  { id: "Space Grotesk", label: "Space Grotesk", weights: [400, 500, 600, 700] },
  { id: "Oswald", label: "Oswald", weights: [400, 500, 600, 700] },
  { id: "Merriweather", label: "Merriweather", weights: [400, 700] },
  { id: "Lora", label: "Lora", weights: [400, 500, 600, 700] },
  { id: "Libre Baskerville", label: "Libre Baskerville", weights: [400, 700] },
  { id: "PT Serif", label: "PT Serif", weights: [400, 700] },
  { id: "Crimson Pro", label: "Crimson Pro", weights: [400, 500, 600, 700] },
];

const FONT_BY_ID = new Map(LANDING_GOOGLE_FONTS.map((font) => [font.id, font]));

export const LANDING_FONT_WEIGHTS: ReadonlyArray<{ id: string; label: string; value: number }> = [
  { id: "regular", label: "Regular", value: 400 },
  { id: "medium", label: "Medium", value: 500 },
  { id: "semibold", label: "Semibold", value: 600 },
  { id: "bold", label: "Bold", value: 700 },
];

export function landingFontById(id: string) {
  return FONT_BY_ID.get(id) ?? null;
}

/** CSS font-family stack for a catalog id. Empty when the block keeps the theme font. */
export function landingFontStack(id: string): string {
  const font = landingFontById(id);
  if (!font) return "";
  if (font.id === "Geist") return '"Geist", ui-sans-serif, system-ui, sans-serif';
  const generic = font.id === "Playfair Display" || font.id === "Merriweather" || font.id === "Lora" || font.id === "Libre Baskerville" || font.id === "PT Serif" || font.id === "Crimson Pro"
    ? "serif"
    : "sans-serif";
  return `"${font.id}", ${generic}`;
}

export function landingFontWeightValue(id: string): number | undefined {
  return LANDING_FONT_WEIGHTS.find((weight) => weight.id === id)?.value;
}

export function collectLandingFontFamilies(
  sections: Array<{ props?: Record<string, unknown> | null }>,
): string[] {
  const out: string[] = [];
  for (const section of sections) {
    const id = String(section.props?.fontFamily ?? "").trim();
    if (!landingFontById(id) || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

/** Stylesheet for the families a page actually uses. Null when nothing is selected. */
export function googleFontsStylesheetHref(families: string[]): string | null {
  const specs: string[] = [];
  for (const id of families) {
    const font = landingFontById(id);
    if (!font || font.source === "local") continue;
    const name = font.id.replace(/ /g, "+");
    specs.push(`family=${name}:wght@${font.weights.join(";")}`);
  }
  if (!specs.length) return null;
  return `https://fonts.googleapis.com/css2?${specs.join("&")}&display=swap`;
}
