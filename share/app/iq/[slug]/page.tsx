import type { Metadata } from "next";
import { HostedIndividualQr } from "@/components/individual-qr/HostedIndividualQr";
import { olaiFavicon } from "@/lib/shareFavicon";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  icons: olaiFavicon,
};

type PageProps = {
  params: Promise<{ slug: string }>;
};

export default async function IndividualQrHostPage({ params }: PageProps) {
  const { slug } = await params;
  return <HostedIndividualQr slug={slug} />;
}
