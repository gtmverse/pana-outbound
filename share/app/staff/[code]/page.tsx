import type { Metadata } from "next";
import { eventsFavicon } from "@/lib/shareFavicon";
import StaffCheckinClient from "./StaffCheckinClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ code: string }>;
};

export const metadata: Metadata = {
  title: "Door check-in",
  icons: eventsFavicon,
  // The link is a credential: keep it out of search engines and referrers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function StaffCheckinPage({ params }: PageProps) {
  const { code } = await params;
  return <StaffCheckinClient code={code} />;
}
