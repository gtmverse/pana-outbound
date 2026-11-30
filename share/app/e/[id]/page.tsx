import type { Metadata } from "next";
import {
  fetchPublicEvent,
  getShareOriginFromRequest,
} from "@/lib/api.server";
import { eventsFavicon } from "@/lib/shareFavicon";
import PublicEventPageClient from "./PublicEventPageClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await fetchPublicEvent(id);

  if (!result.ok || !result.data?.name) {
    return { title: "Event Not Found", icons: eventsFavicon };
  }

  const event = result.data;

  const doc = event?.landing_document;
  const seo = doc?.seo;
  const branding = doc?.branding;
  const pageTitle =
    (typeof seo?.meta_title === "string" && seo.meta_title.trim()) ||
    (typeof branding?.site_title === "string" && branding.site_title.trim()) ||
    event?.name;

  const metaDescription =
    (typeof seo?.meta_description === "string" && seo.meta_description.trim()) ||
    (typeof event?.description === "string" && event.description.trim()) ||
    `Join us at ${event?.name || "this event"}`;

  const faviconUrl =
    typeof branding?.favicon_url === "string" ? branding.favicon_url.trim() : "";

  return {
    title: pageTitle ? `${pageTitle} | Event` : "Event",
    description: metaDescription,
    robots: seo?.noindex ? { index: false, follow: false } : undefined,
    icons: faviconUrl
      ? { icon: [{ url: faviconUrl }], apple: [{ url: faviconUrl }] }
      : eventsFavicon,
  };
}

export default async function PublicEventPage({ params }: PageProps) {
  const { id } = await params;
  const [eventResult, shareOrigin] = await Promise.all([
    fetchPublicEvent(id),
    getShareOriginFromRequest(),
  ]);
  const event = eventResult.ok ? eventResult.data : null;

  return (
    <PublicEventPageClient
      eventId={id}
      initialEvent={event}
      shareOrigin={shareOrigin}
    />
  );
}
