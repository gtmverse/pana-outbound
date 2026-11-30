import type { Metadata } from "next";
import { eventsFavicon } from "@/lib/shareFavicon";
import OrderPageClient from "./OrderPageClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your order",
  icons: eventsFavicon,
  robots: { index: false },
};

type PageProps = {
  params: Promise<{ number: string }>;
  searchParams: Promise<{ token?: string; paid?: string; cancelled?: string }>;
};

export default async function OrderPage({ params, searchParams }: PageProps) {
  const { number } = await params;
  const query = await searchParams;
  return (
    <OrderPageClient
      number={number}
      token={query.token ?? ""}
      returnedFromPayment={query.paid === "1"}
      cancelled={query.cancelled === "1"}
    />
  );
}
