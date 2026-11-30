import React, { useMemo } from "react";
import dynamic from "next/dynamic";
import MainLayout from "@/components/main-layout";
import apiClient from "@/lib/apiClient";
import { integrationsClient, useProviderConnected } from "@/lib/integrations";
import useSWR from "swr";

/** Paginated fetch of demo bookings in [start, end] for the calendar. */
async function fetchDemoBookingsInRange(
  workspaceId: string,
  startIso: string,
  endIso: string,
) {
  const startDate = startIso.slice(0, 10);
  const endDate = endIso.slice(0, 10);
  const pageSize = 100;
  const results: Record<string, unknown>[] = [];
  let page = 1;
  for (;;) {
    const res = await apiClient.get("/v1/demo-bookings/", {
      params: {
        workspace_id: workspaceId,
        start_date_from: startDate,
        start_date_to: endDate,
        page,
        page_size: pageSize,
        ordering: "start_time",
      },
    });
    const batch = res.results || [];
    results.push(...batch);
    if (batch.length < pageSize) break;
    page += 1;
    if (page > 30) break;
  }
  return results;
}
import { Calendar as CalendarIcon } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";

// Dynamically import the Calendar component with SSR disabled
const CalendarView = dynamic(
  () => import("@/components/calendar/CalendarView"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full min-h-[600px] w-full flex-col items-center justify-center bg-white">
        <SectionLoader />
      </div>
    ),
  },
);

export default function EventCalendarPage() {
  const { data: profile } = useSWR("user-profile", () => apiClient.getMe());

  const workspaceId = profile?.active_workspace?.id;

  const hubspotRange = useMemo(() => {
    const start = new Date();
    start.setMonth(start.getMonth() - 2);
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setMonth(end.getMonth() + 6);
    end.setHours(23, 59, 59, 999);
    return { start: start.toISOString(), end: end.toISOString() };
  }, []);

  const { connected: hubspotConnected } = useProviderConnected(
    workspaceId,
    "hubspot",
  );

  const { data: hubspotMeetingsPayload } = useSWR(
    workspaceId && hubspotConnected
      ? [
          "hubspot-meetings-calendar",
          workspaceId,
          hubspotRange.start,
          hubspotRange.end,
        ]
      : null,
    () =>
      integrationsClient.getHubSpotMeetings(workspaceId as string, {
        start: hubspotRange.start,
        end: hubspotRange.end,
      }),
  );

  const hubspotMeetings = hubspotMeetingsPayload?.meetings ?? [];

  const {
    data: events,
    error,
    isLoading,
  } = useSWR(workspaceId ? `events-all-${workspaceId}` : null, async () => {
    const response = await apiClient.get(`/v1/${workspaceId}/events/`);
    return response.results || response.data || response;
  });

  const { data: demoBookings = [] } = useSWR(
    workspaceId
      ? [
          "calendar-demo-bookings",
          workspaceId,
          hubspotRange.start,
          hubspotRange.end,
        ]
      : null,
    () =>
      fetchDemoBookingsInRange(
        workspaceId as string,
        hubspotRange.start,
        hubspotRange.end,
      ),
  );

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col bg-white">
      <div className="min-h-0 w-full min-w-0 flex-1 bg-white p-0">
        {isLoading ? (
          <div className="flex min-h-[600px] h-full w-full flex-col items-center justify-center bg-white">
            <SectionLoader />
          </div>
        ) : error ? (
          <div className="flex h-full min-h-[600px] w-full flex-col items-center justify-center bg-red-50">
            <CalendarIcon className="w-12 h-12 text-red-200 mb-4" />
            <h3 className="text-lg font-bold text-red-900">
              Failed to load events
            </h3>
            <p className="text-red-600/70 text-sm mb-6">
              There was an error connecting to the events service.
            </p>
            <Button variant="outline" onClick={() => window.location.reload()}>
              Try Again
            </Button>
          </div>
        ) : (
          <CalendarView
            events={events || []}
            hubspotMeetings={hubspotMeetings}
            demoBookings={demoBookings}
            workspaceId={workspaceId}
          />
        )}
      </div>
    </div>
  );
}

EventCalendarPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
