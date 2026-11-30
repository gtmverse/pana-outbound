// @ts-nocheck
import { useMemo, useCallback } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import {
  HiOutlineCalendarDays,
  HiOutlineCheckCircle,
  HiOutlinePlay,
  HiOutlineBanknotes,
} from "react-icons/hi2";
import toast from "react-hot-toast";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { formatMoneyCompact } from "@/lib/formatMoney";
import {
  ModuleReportShell,
  ModuleReportKpiGrid,
  ModuleReportKpiCard,
} from "@/components/reports/module-report-shell";
import { ModuleReportHeader } from "@/components/reports/module-report-header";
import { ModuleReportChartCard } from "@/components/reports/module-report-chart-card";
import {
  ReportBarChart,
  ReportDonutChart,
  ReportDrillLink,
  ReportTimeSeriesChart,
} from "@/components/reports/charts/report-charts";
import { useModuleReportFilters } from "@/components/reports/hooks/useModuleReportFilters";
import { useModuleReportExport } from "@/components/reports/hooks/useModuleReportExport";
import { useSavedReportViews } from "@/components/reports/hooks/useSavedReportViews";
import {
  breakdownKeyToListFilter,
  eventsListHref,
} from "@/components/reports/lib/events-report-query";
import type { ModuleReportBreakdownItem } from "@/components/reports/lib/module-report-types";
import { getPresetRange } from "@/lib/dashboardDateRange";

import { objectivesFromApi } from "@/lib/eventGoals";

const FILTER_KEYS = ["event_segment", "objective", "event_type", "team_id"];

const SEGMENT_OPTIONS = [
  { value: "all", label: "All events" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
];

export function EventsReports({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const {
    datePreset,
    rangeStartStr,
    rangeEndStr,
    moduleFilters,
    filterSnapshot,
    setDatePreset,
    setCustomRange,
    setModuleFilter,
    applyFilterSnapshot,
  } = useModuleReportFilters({ filterKeys: FILTER_KEYS });

  const { views, saveView, deleteView, setActiveView } = useSavedReportViews(
    workspaceId,
    "events",
  );

  const reportFilters = useMemo(
    () => ({
      start: rangeStartStr,
      end: rangeEndStr,
      segment: moduleFilters.event_segment || "all",
      objective: moduleFilters.objective,
      event_type: moduleFilters.event_type,
      team_id: moduleFilters.team_id,
    }),
    [rangeStartStr, rangeEndStr, moduleFilters],
  );

  const swrKey = workspaceId
    ? ["events-report", workspaceId, reportFilters]
    : null;

  const { data, isLoading, isValidating } = useSWR(
    swrKey,
    () => apiClient.getEventsReport(workspaceId, reportFilters),
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const { data: objectivesRaw } = useSWR(
    workspaceId ? `events-report-objectives-${workspaceId}` : null,
    () => apiClient.fetch(`/v1/${workspaceId}/event-objectives/`),
  );

  const { data: eventTypesRaw } = useSWR(
    workspaceId ? `events-report-types-${workspaceId}` : null,
    () => apiClient.getEventTypes(workspaceId),
  );

  const { data: teamsRaw } = useSWR(
    workspaceId ? `events-report-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );

  const currency = data?.meta?.currency || "USD";
  const fmtMoney = useCallback(
    (n: number) => formatMoneyCompact(n, currency),
    [currency],
  );

  const objectiveOptions = useMemo(() => {
    const rows = objectivesFromApi(objectivesRaw);
    return [
      { value: "all", label: "All objectives" },
      ...rows.map((o) => ({
        value: String(o.key),
        label: o.name || "Objective",
      })),
    ];
  }, [objectivesRaw]);

  const eventTypeOptions = useMemo(() => {
    const rows = Array.isArray(eventTypesRaw)
      ? eventTypesRaw
      : eventTypesRaw?.results || [];
    return [
      { value: "all", label: "All types" },
      ...rows.map((t: { type_id: string; name?: string }) => ({
        value: String(t.type_id),
        label: t.name || "Type",
      })),
    ];
  }, [eventTypesRaw]);

  const teamOptions = useMemo(() => {
    const teams = Array.isArray(teamsRaw)
      ? teamsRaw
      : teamsRaw?.results || [];
    return [
      { value: "all", label: "All teams" },
      ...teams.map((t: { team_id?: string; id?: string; name?: string }) => ({
        value: String(t.team_id || t.id),
        label: t.name || "Team",
      })),
    ];
  }, [teamsRaw]);

  const filterSelects = [
    {
      key: "event_segment",
      label: "Status",
      value: moduleFilters.event_segment || "all",
      options: SEGMENT_OPTIONS,
      onChange: (v: string) => setModuleFilter("event_segment", v),
    },
    {
      key: "objective",
      label: "Objective",
      value: moduleFilters.objective || "all",
      options: objectiveOptions,
      onChange: (v: string) => setModuleFilter("objective", v),
    },
    {
      key: "event_type",
      label: "Event type",
      value: moduleFilters.event_type || "all",
      options: eventTypeOptions,
      onChange: (v: string) => setModuleFilter("event_type", v),
    },
    {
      key: "team_id",
      label: "Team",
      value: moduleFilters.team_id || "all",
      options: teamOptions,
      onChange: (v: string) => setModuleFilter("team_id", v),
    },
  ];

  const drillHref = (extra?: Record<string, string>) =>
    eventsListHref(workspaceId, reportFilters, extra);

  const onBreakdownClick =
    (kind: "status" | "objective" | "event_type") =>
    (item: ModuleReportBreakdownItem) => {
      const breakdownKind =
        kind === "status"
          ? "segment"
          : kind === "event_type"
            ? "event_type"
            : kind;
      const extra = breakdownKeyToListFilter(breakdownKind, item.key);
      void router.push(drillHref(extra));
    };

  const kpis = data?.kpis;
  const breakdowns = data?.breakdowns;
  const series = data?.series || [];

  const { exportCsv, exportPdf, isExporting } = useModuleReportExport({
    workspaceId,
    module: "events",
    reportTitle: "Events Report",
    data,
    filters: reportFilters,
  });

  if (isLoading && !data) {
    return (
      <div className="flex min-h-[min(420px,65vh)] items-center justify-center">
        <SectionLoader />
      </div>
    );
  }

  return (
    <ModuleReportShell
      header={
        <ModuleReportHeader
          datePreset={datePreset}
          rangeStartStr={rangeStartStr}
          rangeEndStr={rangeEndStr}
          onDatePresetChange={setDatePreset}
          onCustomRangeChange={setCustomRange}
          filterSelects={filterSelects}
          savedViews={views}
          onApplySavedView={(view) => {
            if (view.id === "default") {
              const { startStr, endStr } = getPresetRange("last30");
              applyFilterSnapshot({
                date_preset: "last30",
                start: startStr,
                end: endStr,
                event_segment: "all",
                objective: "all",
                event_type: "all",
                team_id: "all",
              });
              void setActiveView("default");
              return;
            }
            const normalized = { ...view.filters };
            if (
              normalized.event_segment == null &&
              normalized.segment != null &&
              normalized.segment !== "reports"
            ) {
              normalized.event_segment = normalized.segment;
            }
            delete normalized.segment;
            applyFilterSnapshot(normalized);
            void setActiveView(view.id);
          }}
          onSaveCurrentView={async (title) => {
            await saveView(title, filterSnapshot);
          }}
          onDeleteSavedView={async (id) => {
            await deleteView(id);
            toast.success("Saved view removed");
          }}
          isRefreshing={isValidating}
          onExportCsv={exportCsv}
          onExportPdf={exportPdf}
          isExporting={isExporting}
        />
      }
    >
      <ModuleReportKpiGrid>
        <ModuleReportKpiCard
          label="Total events"
          icon={HiOutlineCalendarDays}
          value={(kpis?.total_events ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Active"
          icon={HiOutlinePlay}
          value={(kpis?.active_count ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Completed"
          icon={HiOutlineCheckCircle}
          value={(kpis?.completed_count ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Allocated budget"
          icon={HiOutlineBanknotes}
          value={fmtMoney(kpis?.total_allocated_budget ?? 0)}
        />
      </ModuleReportKpiGrid>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5e7eb] dark:border-border bg-gray-50/50 dark:bg-card/60 px-4 py-2.5 text-sm text-gray-600 dark:text-gray-300">
        <span>
          {rangeStartStr} – {rangeEndStr}
          {" · "}
          Events matching filters
          {" · "}
          {(kpis?.total_leads ?? 0).toLocaleString()} leads ·{" "}
          {(kpis?.total_demo_bookings ?? 0).toLocaleString()} demos
        </span>
        <ReportDrillLink href={drillHref()} label="All events →" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ModuleReportChartCard
          title="By status"
          icon={PieChartIcon}
          action={<ReportDrillLink href={drillHref()} label="All events →" />}
        >
          <ReportDonutChart
            data={breakdowns?.by_status || []}
            onSegmentClick={onBreakdownClick("status")}
            valueLabel="Events"
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard
          title="By objective"
          icon={BarChart3}
          action={<ReportDrillLink href={drillHref()} label="All events →" />}
        >
          <ReportBarChart
            data={breakdowns?.by_objective || []}
            onBarClick={onBreakdownClick("objective")}
            valueLabel="Events"
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard title="By event type" icon={BarChart3}>
          <ReportBarChart
            data={breakdowns?.by_event_type || []}
            onBarClick={onBreakdownClick("event_type")}
            valueLabel="Events"
          />
        </ModuleReportChartCard>

        {(breakdowns?.by_company_participation || []).length > 0 ? (
          <ModuleReportChartCard
            title="Sponsored participation"
            icon={PieChartIcon}
          >
            <ReportDonutChart
              data={breakdowns?.by_company_participation || []}
              valueLabel="Events"
            />
          </ModuleReportChartCard>
        ) : null}

        <ModuleReportChartCard title="Events over time" icon={BarChart3}>
          <ReportTimeSeriesChart data={series} valueLabel="Events" />
        </ModuleReportChartCard>
      </div>
    </ModuleReportShell>
  );
}
