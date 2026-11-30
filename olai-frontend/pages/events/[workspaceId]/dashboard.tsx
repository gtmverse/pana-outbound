// @ts-nocheck
import type { ReactElement } from "react";
import { useMemo } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import StatsCardsGrid from "@/components/dashboard/StatsCardsGrid";
import DashboardChartSkeleton from "@/components/dashboard/DashboardChartSkeleton";
import TeamMembersList from "@/components/dashboard/TeamMembersList";
import DashboardQuickActions from "@/components/dashboard/DashboardQuickActions";
// import DashboardMyTasks from "@/components/dashboard/DashboardMyTasks";
import DashboardRecentLeads from "@/components/dashboard/DashboardRecentLeads";
import DashboardUpcomingEvents from "@/components/dashboard/DashboardUpcomingEvents";
import DashboardTopPerformers from "@/components/dashboard/DashboardTopPerformers";
import DashboardMetricsStrip from "@/components/dashboard/DashboardMetricsStrip";
import DashboardLeadSnapshot from "@/components/dashboard/DashboardLeadSnapshot";
import DashboardEventGoalsCard from "@/components/dashboard/DashboardEventGoalsCard";
import DashboardBudgetHealthCard from "@/components/dashboard/DashboardBudgetHealthCard";
import DashboardBudgetVsActualCard from "@/components/dashboard/DashboardBudgetVsActualCard";
import {
  DashboardFiltersProvider,
  useDashboardFilters,
} from "@/contexts/DashboardFiltersContext";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { SectionLoader } from "@/components/ui/loader";

const EventEngagementChart = dynamic(
  () => import("@/components/dashboard/EventEngagementChart"),
  {
    loading: () => <DashboardChartSkeleton minHeight={360} />,
  },
);

const DashboardCrmImportsCard = dynamic(
  () => import("@/components/dashboard/DashboardCrmImportsCard"),
  {
    loading: () => <DashboardChartSkeleton minHeight={280} />,
  },
);

const TotalExpensesCard = dynamic(
  () => import("@/components/dashboard/TotalExpensesCard"),
  {
    loading: () => <DashboardChartSkeleton minHeight={400} />,
  },
);

// ---------------------------------------------------------------------------
// Shape adapters — map API responses to the props each component expects
// ---------------------------------------------------------------------------

/** StatsCardsGrid expects the shape produced by dashboardAggregates.js */
function adaptKpis(kpis) {
  if (!kpis) return null;
  return {
    totalContacts: kpis.total_contacts ?? 0,
    leadsCaptured: kpis.leads_captured ?? 0,
    leadsGrowth: kpis.leads_growth ?? "—",
    demoBookings: kpis.demo_bookings ?? 0,
    demoGrowth: kpis.demo_growth ?? "—",
    eventsCount: kpis.events_count ?? 0,
    eventsGrowth: kpis.events_growth ?? "—",
    revenueInfluenced: kpis.revenue_influenced ?? 0,
    revenueGrowth: kpis.revenue_growth ?? "—",
    qualified: kpis.qualified ?? 0,
    winRatePercent: kpis.win_rate_percent ?? 0,
    newAttendees: kpis.new_attendees ?? 0,
    returningAttendees: kpis.returning_attendees ?? 0,
    audienceAvailable: kpis.new_attendees != null,
  };
}

/** EventEngagementChart expects dailyLeads, dailyDemos, chartLabels, rangeStartStr, rangeEndStr */
function adaptEngagement(charts) {
  if (!charts?.engagement) return null;
  const e = charts.engagement;
  return {
    rangeStartStr: e.range_start,
    rangeEndStr: e.range_end,
    chartLabels: e.chart_labels,
    dailyLeads: e.daily_leads,
    dailyDemos: e.daily_demos,
  };
}

function adaptCrmImports(charts) {
  if (!charts?.crm_imports) return null;
  const c = charts.crm_imports;
  return {
    rangeStartStr: c.range_start,
    rangeEndStr: c.range_end,
    chartLabels: c.chart_labels,
    dailyCrmLeads: c.daily_crm_leads,
    dailyCrmDemos: c.daily_crm_demos,
    bySource: c.by_source || [],
    totalLeads: c.total_leads ?? 0,
    totalDemos: c.total_demos ?? 0,
  };
}

/** TotalExpensesCard expects totalExpensesAmount and expenseBreakdown */
function adaptExpenses(charts) {
  if (!charts?.expenses) return null;
  const ex = charts.expenses;
  return {
    totalExpensesAmount: ex.total_amount ?? 0,
    expenseBreakdown: ex.breakdown ?? [],
  };
}

function adaptBudgetVsActual(charts) {
  return charts?.budget_vs_actual ?? [];
}

function resolveRouteWorkspaceId(router) {
  if (!router?.isReady || !router.query?.workspaceId) return undefined;
  const raw = router.query.workspaceId;
  return Array.isArray(raw) ? raw[0] : raw;
}

// ---------------------------------------------------------------------------
// Dashboard body
// ---------------------------------------------------------------------------

function DashboardBody() {
  const router = useRouter();
  const { rangeStartStr, rangeEndStr, eventId, datePreset } = useDashboardFilters();

  const routeWorkspaceId = resolveRouteWorkspaceId(router);
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  // Prefer URL workspace so bootstrap starts without waiting on /users/.
  const workspaceId = routeWorkspaceId || userData?.active_workspace?.id;
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";
  const planSegment = getPlanSegmentFromMe(userData);

  const filterParams = useMemo(
    () => ({ start: rangeStartStr, end: rangeEndStr, eventId }),
    [rangeStartStr, rangeEndStr, eventId],
  );

  const drillFilters = useMemo(
    () => ({
      start: rangeStartStr,
      end: rangeEndStr,
      eventId,
      datePreset,
    }),
    [rangeStartStr, rangeEndStr, eventId, datePreset],
  );

  const bootstrapKey =
    workspaceId && userData && planSegment !== "individual"
      ? ["dashboard-bootstrap", workspaceId, rangeStartStr, rangeEndStr, eventId]
      : null;
  const {
    data: bootstrapRaw,
    error: bootstrapError,
    isLoading: bootstrapLoading,
    isValidating: bootstrapValidating,
  } = useSWR(
    bootstrapKey,
    () => apiClient.getDashboardBootstrap(workspaceId, filterParams),
    { revalidateOnFocus: false, dedupingInterval: 30_000, keepPreviousData: true },
  );

  const kpisRaw = bootstrapRaw?.kpis;
  const chartsRaw = bootstrapRaw?.charts;
  // Prefer slim secondary from bootstrap; fall back to legacy shape if absent.
  const secondaryRaw = bootstrapRaw?.secondary ?? null;

  const kpisData = useMemo(() => adaptKpis(kpisRaw), [kpisRaw]);
  const engagementData = useMemo(() => adaptEngagement(chartsRaw), [chartsRaw]);
  const crmImportsData = useMemo(() => adaptCrmImports(chartsRaw), [chartsRaw]);
  const expensesData = useMemo(() => adaptExpenses(chartsRaw), [chartsRaw]);
  const budgetVsActualData = useMemo(
    () => adaptBudgetVsActual(chartsRaw),
    [chartsRaw],
  );

  const kpisSpinning = Boolean(bootstrapLoading && bootstrapRaw == null);
  const chartsSpinning = Boolean(bootstrapLoading && bootstrapRaw == null);
  const secondarySpinning = Boolean(bootstrapLoading && bootstrapRaw == null);
  const isRefreshing = Boolean(bootstrapValidating && bootstrapRaw != null);

  const anyError = bootstrapError;

  if (!userData || planSegment === "individual") {
    return <SectionLoader className="min-h-[40vh]" />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-8 bg-gradient-to-b from-slate-50/90 via-white to-white px-4 pb-8 pt-5 sm:gap-10 sm:px-6 sm:pt-6">
      <DashboardHeader workspaceId={workspaceId} isRefreshing={isRefreshing} />

      {anyError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Could not load dashboard data.{" "}
          {anyError.message || "Please try again."}
        </div>
      )}

      <div className="flex w-full flex-col gap-6 sm:gap-8">
        <StatsCardsGrid
          data={kpisData}
          loading={kpisSpinning || !workspaceId}
          currency={workspaceCurrency}
        />

        <DashboardMetricsStrip
          workspaceId={workspaceId}
          filters={drillFilters}
          totalContacts={kpisData?.totalContacts ?? 0}
          qualified={kpisData?.qualified ?? 0}
          winRatePercent={kpisData?.winRatePercent ?? 0}
          pendingCount={secondaryRaw?.expenses?.kpis?.pending_count ?? 0}
          conversionRatePercent={
            secondaryRaw?.demos?.kpis?.conversion_rate_percent ?? 0
          }
          noShowRatePercent={
            secondaryRaw?.demos?.kpis?.no_show_rate_percent ?? 0
          }
          newAttendees={kpisData?.newAttendees ?? 0}
          returningAttendees={kpisData?.returningAttendees ?? 0}
          audienceAvailable={kpisData?.audienceAvailable ?? false}
          loading={kpisSpinning && !bootstrapRaw}
        />

        <div className="grid w-full grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] xl:gap-8">
          <div className="flex min-w-0 w-full flex-col gap-6 sm:gap-8">
            {/* <DashboardMyTasks workspaceId={workspaceId} /> */}
            <EventEngagementChart
              data={engagementData}
              loading={chartsSpinning}
              workspaceId={workspaceId}
              filters={drillFilters}
            />
            <DashboardCrmImportsCard
              data={crmImportsData}
              loading={chartsSpinning}
            />
            <DashboardLeadSnapshot
              workspaceId={workspaceId}
              filters={drillFilters}
              leadStatus={secondaryRaw?.breakdowns?.lead_status ?? []}
              leadSource={secondaryRaw?.breakdowns?.lead_source ?? []}
              loading={secondarySpinning || !workspaceId}
            />
            <DashboardBudgetVsActualCard
              workspaceId={workspaceId}
              filters={drillFilters}
              rows={budgetVsActualData}
              currency={workspaceCurrency}
              loading={chartsSpinning || !workspaceId}
            />
            <DashboardEventGoalsCard
              workspaceId={workspaceId}
              filters={drillFilters}
              events={secondaryRaw?.events?.results ?? []}
              loading={secondarySpinning || !workspaceId}
            />
            <DashboardTopPerformers workspaceId={workspaceId} />
            <DashboardRecentLeads workspaceId={workspaceId} />
            <DashboardUpcomingEvents workspaceId={workspaceId} compact />
          </div>

          <div className="flex flex-col gap-4 min-w-0 xl:sticky xl:top-6 self-start">
            <TeamMembersList workspaceId={workspaceId} />
            <DashboardQuickActions workspaceId={workspaceId} />
            <DashboardBudgetHealthCard
              workspaceId={workspaceId}
              filters={drillFilters}
              byHealth={secondaryRaw?.budgets?.breakdowns?.by_health ?? []}
              utilizationPercent={
                secondaryRaw?.budgets?.kpis?.utilization_percent ?? 0
              }
              loading={secondarySpinning || !workspaceId}
            />
            <TotalExpensesCard
              data={expensesData}
              loading={chartsSpinning}
              currency={workspaceCurrency}
              filters={drillFilters}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WorkspaceDashboard() {
  return (
    <DashboardFiltersProvider>
      <DashboardBody />
    </DashboardFiltersProvider>
  );
}

WorkspaceDashboard.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
