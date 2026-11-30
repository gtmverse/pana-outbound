import type { Metadata } from "next";
import { fetchPublicBadge } from "@/lib/api.server";
import { eventsFavicon } from "@/lib/shareFavicon";
import PublicBadgePageClient from "./PublicBadgePageClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ eventId: string; slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { eventId, slug } = await params;
  const result = await fetchPublicBadge(eventId, slug);
  if (!result.ok) {
    return { title: "Event pass", icons: eventsFavicon };
  }
  const name = String(result.data.attendee_name || "Attendee");
  const event = (result.data.event || {}) as Record<string, unknown>;
  const eventName = String(event.name || "Event");
  return { title: `${name} — ${eventName}`, icons: eventsFavicon };
}

export default async function PublicBadgePage({ params }: PageProps) {
  const { eventId, slug } = await params;
  const result = await fetchPublicBadge(eventId, slug);
  const pass = result.ok ? result.data : null;
  return (
    <PublicBadgePageClient
      eventId={eventId}
      slug={slug}
      initialPass={pass}
    />
  );
}
