import type { Metadata } from "next";
import { eventsFavicon } from "@/lib/shareFavicon";
import ReceiptClient from "./ReceiptClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Receipt",
  icons: eventsFavicon,
  robots: { index: false },
};

type PageProps = {
  params: Promise<{ number: string }>;
  searchParams: Promise<{ token?: string }>;
};

export default async function ReceiptPage({ params, searchParams }: PageProps) {
  const { number } = await params;
  const query = await searchParams;
  return <ReceiptClient number={number} token={query.token ?? ""} />;
}
