// @ts-nocheck
import { useMemo } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import {
  HiOutlineCheckCircle,
  HiOutlineSparkles,
  HiOutlineTrophy,
  HiOutlineUserGroup,
  HiOutlineUsers,
} from "react-icons/hi2";
import toast from "react-hot-toast";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { LEAD_SOURCE_FILTER_OPTIONS } from "@/lib/leadSource";
import { useLeadSources } from "@/hooks/useLeadSources";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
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
  leadsListHref,
} from "@/components/reports/lib/leads-report-query";
import type { ModuleReportBreakdownItem } from "@/components/reports/lib/module-report-types";
import { getPresetRange } from "@/lib/dashboardDateRange";

const FILTER_KEYS = ["status", "source", "team_id"];

export function LeadsReports({ workspaceId }: { workspaceId: string }) {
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
    "leads",
  );

  const { statuses } = useLeadStatuses(workspaceId);

  const reportFilters = useMemo(
    () => ({
      start: rangeStartStr,
      end: rangeEndStr,
      ...moduleFilters,
    }),
    [rangeStartStr, rangeEndStr, moduleFilters],
  );

  const swrKey = workspaceId
    ? ["leads-report", workspaceId, reportFilters]
    : null;

  const { data, isLoading, isValidating } = useSWR(
    swrKey,
    () => apiClient.getLeadsReport(workspaceId, reportFilters),
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const { exportCsv, exportPdf, isExporting } = useModuleReportExport({
    workspaceId,
    module: "leads",
    reportTitle: "Leads Report",
    data,
    filters: reportFilters,
  });
  const { sources: apiLeadSources } = useLeadSources();


  const { data: teamsRaw } = useSWR(
    workspaceId ? `leads-report-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );

  const statusOptions = useMemo(
    () => [
      { value: "all", label: "All statuses" },
      ...statuses.map((s) => ({
        value: s.slug,
        label: s.label || s.slug,
      })),
    ],
    [statuses],
  );

  const sourceOptions = useMemo(
    () => [
      { value: "all", label: "All sources" },
      ...apiLeadSources
        .filter((o) => o.value !== "all")
        .map((o) => ({ value: o.value, label: o.label })),
    ],
    [apiLeadSources],
  );


  const teamOptions = useMemo(() => {
    const teams = Array.isArray(teamsRaw)
      ? teamsRaw
      : teamsRaw?.results || [];
    return [
      { value: "all", label: "All teams" },
      ...teams.map((t: { id: string; name?: string }) => ({
        value: String(t.id),
        label: t.name || "Team",
      })),
    ];
  }, [teamsRaw]);

  const filterSelects = [
    {
      key: "status",
      label: "Status",
      value: moduleFilters.status || "all",
      options: statusOptions,
      onChange: (v: string) => setModuleFilter("status", v),
    },
    {
      key: "source",
      label: "Source",
      value: moduleFilters.source || "all",
      options: sourceOptions,
      onChange: (v: string) => setModuleFilter("source", v),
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
    leadsListHref(workspaceId, reportFilters, extra);

  const onBreakdownClick =
    (kind: "status" | "source") =>
    (item: ModuleReportBreakdownItem) => {
      const extra = breakdownKeyToListFilter(kind, item.key);
      void router.push(drillHref(extra));
    };

  const kpis = data?.kpis;
  const breakdowns = data?.breakdowns;
  const series = data?.series || [];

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
                status: "all",
                source: "all",
                team_id: "all",
              });
              void setActiveView("default");
              return;
            }
            applyFilterSnapshot(view.filters);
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
          label="Total leads"
          icon={HiOutlineUsers}
          value={(kpis?.total ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="CRM imported"
          icon={HiOutlineUserGroup}
          value={(kpis?.crm_imported ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Qualified"
          icon={HiOutlineSparkles}
          value={(kpis?.qualified ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Won"
          icon={HiOutlineTrophy}
          value={(kpis?.won ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Win rate"
          icon={HiOutlineCheckCircle}
          value={`${kpis?.win_rate_percent ?? 0}%`}
        />
      </ModuleReportKpiGrid>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5e7eb] bg-gray-50/50 px-4 py-2.5 text-sm text-gray-600">
        <span>
          {rangeStartStr} – {rangeEndStr}
          {" · "}
          {(kpis?.total ?? 0).toLocaleString()} captured leads in selected period
          {(kpis?.crm_imported ?? 0) > 0
            ? ` · ${(kpis?.crm_imported ?? 0).toLocaleString()} CRM imports (separate)`
            : ""}
        </span>
        <ReportDrillLink href={drillHref()} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ModuleReportChartCard
          title="By status"
          icon={PieChartIcon}
          action={
            <ReportDrillLink href={drillHref()} label="All leads →" />
          }
        >
          <ReportDonutChart
            data={breakdowns?.by_status || []}
            onSegmentClick={onBreakdownClick("status")}
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard
          title="By source"
          icon={BarChart3}
          action={
            <ReportDrillLink href={drillHref()} label="All leads →" />
          }
        >
          <ReportBarChart
            data={breakdowns?.by_source || []}
            onBarClick={onBreakdownClick("source")}
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard
          title="Leads over time"
          icon={BarChart3}
          className="lg:col-span-2"
        >
          <ReportTimeSeriesChart data={series} />
        </ModuleReportChartCard>

        {(kpis?.crm_imported ?? 0) > 0 ||
        (breakdowns?.crm_by_source || []).length > 0 ? (
          <>
            <ModuleReportChartCard
              title="CRM imports by source"
              icon={PieChartIcon}
            >
              <p className="mb-3 text-xs text-gray-500">
                Synced from HubSpot, Pipedrive, etc. — not included in Total
                leads above.
              </p>
              <ReportDonutChart data={breakdowns?.crm_by_source || []} />
            </ModuleReportChartCard>
            <ModuleReportChartCard
              title="CRM imports over time"
              icon={BarChart3}
            >
              <ReportTimeSeriesChart data={data?.crm_series || []} />
            </ModuleReportChartCard>
          </>
        ) : null}
      </div>
    </ModuleReportShell>
  );
}
