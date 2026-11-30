import type { Metadata } from "next";
import { fetchAttendeePortal } from "@/lib/api.server";
import { eventsFavicon } from "@/lib/shareFavicon";
import AttendeePortalClient from "./AttendeePortalClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ code: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { code } = await params;
  const result = await fetchAttendeePortal(code);
  if (!result.ok) {
    return { title: "Your ticket", icons: eventsFavicon, robots: { index: false } };
  }
  const event = (result.data.event || {}) as Record<string, unknown>;
  return {
    title: `Your ticket — ${String(event.name || "Event")}`,
    icons: eventsFavicon,
    robots: { index: false },
  };
}

export default async function AttendeePortalPage({ params }: PageProps) {
  const { code } = await params;
  const result = await fetchAttendeePortal(code);
  return (
    <AttendeePortalClient
      code={code}
      initialPortal={result.ok ? result.data : null}
      unreachable={!result.ok && result.reason === "api_unreachable"}
    />
  );
}
