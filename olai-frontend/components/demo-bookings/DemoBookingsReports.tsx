// @ts-nocheck
import { useMemo } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import {
  HiOutlineCalendarDays,
  HiOutlineCheckCircle,
  HiOutlineLink,
  HiOutlineXCircle,
} from "react-icons/hi2";
import toast from "react-hot-toast";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { listEvents } from "@/lib/eventsService";
import { DEMO_MEETING_MODES } from "@/lib/demo-meeting-modes";
import { ModuleReportShell, ModuleReportKpiGrid, ModuleReportKpiCard } from "@/components/reports/module-report-shell";
import { ModuleReportHeader } from "@/components/reports/module-report-header";
import {
  ModuleReportChartCard,
} from "@/components/reports/module-report-chart-card";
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
  demoBookingsListHref,
} from "@/components/reports/lib/demo-bookings-report-query";
import type { ModuleReportBreakdownItem } from "@/components/reports/lib/module-report-types";
import { getPresetRange } from "@/lib/dashboardDateRange";

const FILTER_KEYS = [
  "status",
  "source",
  "mode",
  "sales_rep",
  "workspace_event_id",
];

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "scheduled", label: "Scheduled" },
  { value: "completed", label: "Attended" },
  { value: "cancelled", label: "Cancelled" },
  { value: "no-show", label: "No-show" },
  { value: "rescheduled", label: "Rescheduled" },
];

const SOURCE_OPTIONS = [
  { value: "all", label: "All sources" },
  { value: "calendly", label: "Calendly" },
  { value: "manual", label: "Manual" },
  { value: "hubspot", label: "HubSpot" },
  { value: "qr_form", label: "QR Form" },
];

export function DemoBookingsReports({ workspaceId }: { workspaceId: string }) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const isIndividualPlan = getPlanSegmentFromMe(userData) === "individual";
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
    "demo_bookings",
  );

  const reportFilters = useMemo(
    () => ({
      start: rangeStartStr,
      end: rangeEndStr,
      ...moduleFilters,
    }),
    [rangeStartStr, rangeEndStr, moduleFilters],
  );

  const swrKey = workspaceId
    ? ["demo-bookings-report", workspaceId, reportFilters]
    : null;

  const { data, isLoading, isValidating } = useSWR(
    swrKey,
    () => apiClient.getDemoBookingsReport(workspaceId, reportFilters),
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const { data: eventsData } = useSWR(
    workspaceId ? `report-events-${workspaceId}` : null,
    () => listEvents(workspaceId, { page_size: 500 }),
  );

  const { data: membersRaw } = useSWR(
    workspaceId ? `report-members-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const eventOptions = useMemo(() => {
    const rows = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || [];
    return [
      { value: "all", label: "All events" },
      ...rows.map((ev: { id: string; name?: string }) => ({
        value: String(ev.id),
        label: ev.name || "Event",
      })),
    ];
  }, [eventsData]);

  const salesRepOptions = useMemo(() => {
    const members = Array.isArray(membersRaw)
      ? membersRaw
      : membersRaw?.results || [];
    return [
      { value: "all", label: "All reps" },
      ...members
        .filter((m: { user_email?: string }) => m.user_email)
        .map((m: { user_email: string; user_name?: string }) => ({
          value: m.user_email,
          label: m.user_name || m.user_email,
        })),
    ];
  }, [membersRaw]);

  const modeOptions = useMemo(
    () => [
      { value: "all", label: "All modes" },
      ...DEMO_MEETING_MODES.map((m) => ({ value: m.value, label: m.label })),
    ],
    [],
  );

  const filterSelects = [
    {
      key: "status",
      label: "Status",
      value: moduleFilters.status || "all",
      options: STATUS_OPTIONS,
      onChange: (v: string) => setModuleFilter("status", v),
    },
    {
      key: "source",
      label: "Source",
      value: moduleFilters.source || "all",
      options: SOURCE_OPTIONS,
      onChange: (v: string) => setModuleFilter("source", v),
    },
    {
      key: "mode",
      label: "Mode",
      value: moduleFilters.mode || "all",
      options: modeOptions,
      onChange: (v: string) => setModuleFilter("mode", v),
    },
    {
      key: "workspace_event_id",
      label: "Event",
      value: moduleFilters.workspace_event_id || "all",
      options: eventOptions,
      onChange: (v: string) => setModuleFilter("workspace_event_id", v),
    },
    {
      key: "sales_rep",
      label: "Sales rep",
      value: moduleFilters.sales_rep || "all",
      options: salesRepOptions,
      onChange: (v: string) => setModuleFilter("sales_rep", v),
    },
  ].filter((item) => !(isIndividualPlan && item.key === "sales_rep"));

  const drillHref = (extra?: Record<string, string>) =>
    demoBookingsListHref(workspaceId, reportFilters, extra);

  const onBreakdownClick =
    (kind: "status" | "source" | "mode") =>
    (item: ModuleReportBreakdownItem) => {
      const extra = breakdownKeyToListFilter(kind, item.key);
      void router.push(drillHref(extra));
    };

  const kpis = data?.kpis;
  const breakdowns = data?.breakdowns;
  const series = data?.series || [];

  const { exportCsv, exportPdf, isExporting } = useModuleReportExport({
    workspaceId,
    module: "demo-bookings",
    reportTitle: "Demo Bookings Report",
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
                status: "all",
                source: "all",
                mode: "all",
                sales_rep: "all",
                workspace_event_id: "all",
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
          label="Total demos"
          icon={HiOutlineCalendarDays}
          value={(kpis?.total ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="CRM imported"
          icon={HiOutlineLink}
          value={(kpis?.crm_imported ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Completed"
          icon={HiOutlineCheckCircle}
          value={(kpis?.completed ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Converted to lead"
          icon={HiOutlineLink}
          value={
            <>
              {(kpis?.converted ?? 0).toLocaleString()}
              <span className="ml-1 font-medium text-gray-500">
                ({kpis?.conversion_rate_percent ?? 0}%)
              </span>
            </>
          }
        />
        <ModuleReportKpiCard
          label="No-show rate"
          icon={HiOutlineXCircle}
          value={
            <>
              {kpis?.no_show_rate_percent ?? 0}%
              <span className="ml-1 font-medium text-gray-500">
                ({kpis?.no_show_count ?? 0})
              </span>
            </>
          }
        />
      </ModuleReportKpiGrid>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5e7eb] bg-gray-50/50 px-4 py-2.5 text-sm text-gray-600">
        <span>
          {rangeStartStr} – {rangeEndStr}
          {" · "}
          {(kpis?.total ?? 0).toLocaleString()} demos in selected period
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
            <ReportDrillLink href={drillHref()} label="All bookings →" />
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
            <ReportDrillLink href={drillHref()} label="All bookings →" />
          }
        >
          <ReportBarChart
            data={breakdowns?.by_source || []}
            onBarClick={onBreakdownClick("source")}
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard title="By meeting mode" icon={BarChart3}>
          <ReportBarChart
            data={breakdowns?.by_mode || []}
            onBarClick={onBreakdownClick("mode")}
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard title="Demos over time" icon={BarChart3}>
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
                HubSpot (and other CRM) meetings — not included in Total demos
                above.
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

/** @deprecated Use DemoBookingsReports */
export function DemoBookingsOverview({ workspaceId }: { workspaceId: string }) {
  return <DemoBookingsReports workspaceId={workspaceId} />;
}
