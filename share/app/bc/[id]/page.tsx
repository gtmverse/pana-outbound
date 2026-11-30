import type { Metadata } from "next";
import { fetchPublicBusinessCard } from "@/lib/api.server";
import { faviconForPlan } from "@/lib/shareFavicon";
import PublicBusinessCardPageClient from "./PublicBusinessCardPageClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await fetchPublicBusinessCard(id);

  if (!result.ok) {
    return { title: "Business card", icons: faviconForPlan(undefined) };
  }

  const card = result.data;

  return {
    title:
      (typeof card.full_name === "string" && card.full_name) || "Business card",
    icons: faviconForPlan(card.plan_segment),
  };
}

export default async function PublicBusinessCardPage({ params }: PageProps) {
  const { id } = await params;
  const result = await fetchPublicBusinessCard(id);
  const card = result.ok ? result.data : null;

  return <PublicBusinessCardPageClient cardId={id} initialCard={card} />;
}
