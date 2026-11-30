import { Playfair_Display, Poppins, Sora } from "next/font/google";

/** App UI — self-hosted in styles/globals.css (@font-face + font-sans in Tailwind) */
export const geistSans = {
  className: "font-sans",
  variable: "",
};

/**
 * Used by business-card / display templates via CSS variable.
 * Fonts are loaded via preconnect in pages/_document.js and defined in styles/globals.css.
 */
export const sora = {
  className: "font-sora",
  variable: "",
};

export const playfair = {
  className: "font-playfair",
  variable: "",
};

export const poppins = Poppins({
  subsets: ["latin"],
  variable: "--font-poppins",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

export const fontVariables = `${sora.variable} ${playfair.variable} ${poppins.variable}`;
