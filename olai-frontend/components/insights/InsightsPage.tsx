// @ts-nocheck
import { useMemo } from "react";
import dynamic from "next/dynamic";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { useInsightsFilters } from "@/contexts/InsightsFiltersContext";
import DashboardTopPerformers from "@/components/dashboard/DashboardTopPerformers";
import DashboardChartSkeleton from "@/components/dashboard/DashboardChartSkeleton";
import InsightsHeader from "./InsightsHeader";
import InsightsKpisGrid from "./InsightsKpisGrid";
import InsightsEventsTable from "./InsightsEventsTable";
import InsightsMembersTable from "./InsightsMembersTable";
import InsightsActivityFeed from "./InsightsActivityFeed";

const InsightsActivityChart = dynamic(() => import("./InsightsActivityChart"), {
  loading: () => <DashboardChartSkeleton minHeight={360} />,
});

const InsightsEngagementDonut = dynamic(() => import("./InsightsEngagementDonut"), {
  loading: () => <DashboardChartSkeleton minHeight={280} />,
});

const InsightsBreakdownDonuts = dynamic(() => import("./InsightsBreakdownDonuts"), {
  loading: () => <DashboardChartSkeleton minHeight={240} />,
});

export default function InsightsPage() {
  const {
    rangeStartStr,
    rangeEndStr,
    eventId,
    teamId,
    memberId,
  } = useInsightsFilters();

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const filters = useMemo(
    () => ({
      start: rangeStartStr,
      end: rangeEndStr,
      eventId,
      teamId,
      memberId,
    }),
    [rangeStartStr, rangeEndStr, eventId, teamId, memberId],
  );

  const swrConfig = {
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
    keepPreviousData: true,
  };

  const summaryKey = workspaceId
    ? ["insights-summary", workspaceId, filters]
    : null;
  const seriesKey = workspaceId
    ? ["insights-series", workspaceId, filters]
    : null;
  const breakdownsKey = workspaceId
    ? ["insights-breakdowns", workspaceId, filters]
    : null;
  const eventsKey = workspaceId
    ? ["insights-events", workspaceId, filters]
    : null;
  const membersKey = workspaceId
    ? ["insights-members", workspaceId, filters]
    : null;
  const activityKey = workspaceId
    ? ["insights-activity", workspaceId, filters]
    : null;
  const performersKey = workspaceId
    ? [
        "insights-top-performers",
        workspaceId,
        rangeStartStr,
        rangeEndStr,
        eventId,
      ]
    : null;

  const {
    data: summary,
    error: summaryError,
    isLoading: summaryLoading,
    isValidating: summaryValidating,
  } = useSWR(
    summaryKey,
    () => apiClient.getInsightsSummary(workspaceId, filters),
    swrConfig,
  );
  const { data: series, isLoading: seriesLoading } = useSWR(
    seriesKey,
    () => apiClient.getInsightsSeries(workspaceId, filters),
    swrConfig,
  );
  const { data: breakdowns, isLoading: breakdownsLoading } = useSWR(
    breakdownsKey,
    () => apiClient.getInsightsBreakdowns(workspaceId, filters),
    swrConfig,
  );
  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    eventsKey,
    () => apiClient.getInsightsEvents(workspaceId, filters),
    swrConfig,
  );
  const { data: membersData, isLoading: membersLoading } = useSWR(
    membersKey,
    () => apiClient.getInsightsMembers(workspaceId, filters),
    swrConfig,
  );
  const { data: activityData, isLoading: activityLoading } = useSWR(
    activityKey,
    () => apiClient.getInsightsActivity(workspaceId, filters, 100),
    swrConfig,
  );
  const { data: performersData } = useSWR(
    performersKey,
    () =>
      apiClient.getDashboardTopPerformers(workspaceId, {
        start: rangeStartStr,
        end: rangeEndStr,
        eventId,
        metric: "leads",
        limit: 10,
      }),
    swrConfig,
  );

  const summarySpinning = Boolean(
    workspaceId && summaryLoading && summary == null && !summaryError,
  );
  const isRefreshing = Boolean(summaryValidating && summary != null);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-8 bg-gradient-to-b from-slate-50/90 via-white to-white px-4 pb-10 pt-5 sm:gap-10 sm:px-6 sm:pt-6">
      <InsightsHeader
        workspaceId={workspaceId}
        isRefreshing={isRefreshing}
        exportSnapshot={{
          summary,
          series,
          breakdowns,
          eventsData,
          membersData,
          activityData,
          performersData,
          currency: workspaceCurrency,
          workspaceName: userData?.active_workspace?.name || "",
        }}
      />

      <InsightsKpisGrid
        data={summary}
        loading={summarySpinning || !workspaceId}
        error={summaryError}
        currency={workspaceCurrency}
      />

      <div className="grid w-full grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:gap-8">
        <InsightsActivityChart data={series} loading={seriesLoading} />
        <InsightsEngagementDonut
          data={breakdowns?.engagement}
          loading={breakdownsLoading}
        />
      </div>

      <InsightsBreakdownDonuts data={breakdowns} loading={breakdownsLoading} />

      <DashboardTopPerformers
        workspaceId={workspaceId}
        rangeStartStr={rangeStartStr}
        rangeEndStr={rangeEndStr}
      />

      <InsightsEventsTable
        workspaceId={workspaceId}
        data={eventsData}
        loading={eventsLoading}
        currency={workspaceCurrency}
      />

      <InsightsMembersTable data={membersData} loading={membersLoading} />

      <InsightsActivityFeed data={activityData} loading={activityLoading} />
    </div>
  );
}
