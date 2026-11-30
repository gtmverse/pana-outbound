import {
  LANDING_GOOGLE_FONTS,
  googleFontsStylesheetHref,
} from "./landing-google-fonts";

export function LandingGoogleFontLinks({ families }: { families: string[] }) {
  const href = googleFontsStylesheetHref(families);
  if (!href) return null;
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link rel="stylesheet" href={href} />
    </>
  );
}

/** Every catalog face, so the font menu and the canvas can draw the selection. */
export function LandingEditorFontLinks() {
  return (
    <LandingGoogleFontLinks families={LANDING_GOOGLE_FONTS.map((font) => font.id)} />
  );
}
