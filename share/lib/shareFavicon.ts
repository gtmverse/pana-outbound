import type { Metadata } from "next";

/** Pana Outbound mark. Team share pages keep this. */
export const eventsFavicon: NonNullable<Metadata["icons"]> = {
  icon: [{ url: "/pana-space-icon.svg", type: "image/svg+xml" }],
};

/** Pana Olai mark. Individual-plan share pages use this. */
export const olaiFavicon: NonNullable<Metadata["icons"]> = {
  icon: [{ url: "/images/pana-olai-favicon.ico", sizes: "any" }],
  apple: [{ url: "/images/pana-olai-favicon.ico" }],
};

export function faviconForPlan(planSegment: unknown) {
  return planSegment === "individual" ? olaiFavicon : eventsFavicon;
}
