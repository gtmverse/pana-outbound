import type { Metadata } from "next";
import type { ReactNode } from "react";
import { eventsFavicon } from "@/lib/shareFavicon";

export const metadata: Metadata = {
  title: "Exhibitor portal",
  icons: eventsFavicon,
  robots: { index: false },
};

export default function ExhibitorLayout({ children }: { children: ReactNode }) {
  return children;
}
