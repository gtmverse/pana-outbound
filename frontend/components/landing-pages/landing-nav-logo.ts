/** Default Pana wordmarks served from /public/images. */
export const PANA_NAV_LOGO_LIGHT = "/images/pana-space.svg";
export const PANA_NAV_LOGO_DARK = "/images/pana-space-white.svg";

export type NavLogoVariant = "light" | "dark";

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export function defaultPanaNavLogo(variant: NavLogoVariant = "dark"): string {
  return variant === "light" ? PANA_NAV_LOGO_LIGHT : PANA_NAV_LOGO_DARK;
}

/**
 * Nav logo priority:
 * 1. Logo uploaded on the navigation block
 * 2. Workspace / company logo
 * 3. Pana default wordmark
 */
export function resolveNavLogoUrl({
  sectionLogoUrl,
  companyLogoUrl,
  navVariant = "dark",
}: {
  sectionLogoUrl?: unknown;
  companyLogoUrl?: unknown;
  navVariant?: NavLogoVariant;
}): string {
  const section = str(sectionLogoUrl);
  if (section) return section;

  const company = str(companyLogoUrl);
  if (company) return company;

  return defaultPanaNavLogo(navVariant);
}

export function resolveNavLogoSource({
  sectionLogoUrl,
  companyLogoUrl,
}: {
  sectionLogoUrl?: unknown;
  companyLogoUrl?: unknown;
}): "section" | "company" | "pana" {
  if (str(sectionLogoUrl)) return "section";
  if (str(companyLogoUrl)) return "company";
  return "pana";
}
