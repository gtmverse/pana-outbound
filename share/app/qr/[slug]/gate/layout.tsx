import type { Metadata } from "next";
import { eventsFavicon } from "@/lib/shareFavicon";

export const metadata: Metadata = {
  icons: eventsFavicon,
};

export default function QrGateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
