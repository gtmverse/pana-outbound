// @ts-nocheck
import { useMemo, useCallback } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import {
  HiOutlineBanknotes,
  HiOutlineChartPie,
  HiOutlineRectangleStack,
  HiOutlineScale,
} from "react-icons/hi2";
import {
  ResponsiveContainer,
  Tooltip,
  Legend,
  XAxis,
  YAxis,
  CartesianGrid,
  BarChart,
  Bar,
} from "recharts";
import toast from "react-hot-toast";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { listEvents } from "@/lib/eventsService";
import { formatMoneyCompact } from "@/lib/formatMoney";
import {
  ModuleReportShell,
  ModuleReportKpiGrid,
  ModuleReportKpiCard,
} from "@/components/reports/module-report-shell";
import { ModuleReportHeader } from "@/components/reports/module-report-header";
import {
  ModuleReportChartCard,
  ModuleReportChartEmpty,
} from "@/components/reports/module-report-chart-card";
import {
  ReportDonutChart,
  ReportDrillLink,
  ReportTimeSeriesChart,
} from "@/components/reports/charts/report-charts";
import { useModuleReportFilters } from "@/components/reports/hooks/useModuleReportFilters";
import { useModuleReportExport } from "@/components/reports/hooks/useModuleReportExport";
import { useSavedReportViews } from "@/components/reports/hooks/useSavedReportViews";
import {
  breakdownKeyToListFilter,
  budgetsListHref,
} from "@/components/reports/lib/budgets-report-query";
import type { ModuleReportBreakdownItem } from "@/components/reports/lib/module-report-types";
import { getPresetRange } from "@/lib/dashboardDateRange";

const FILTER_KEYS = ["event", "health"];

const HEALTH_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "on_track", label: "On track" },
  { value: "at_risk", label: "At risk" },
  { value: "over_budget", label: "Over budget" },
];

const tooltipStyle = {
  backgroundColor: "#fff",
  borderRadius: "8px",
  border: "1px solid #e5e7eb",
  fontSize: "12px",
};

function BudgetVsActualChart({
  data,
  formatValue,
}: {
  data: { label: string; budget: number; spent: number }[];
  formatValue: (n: number) => string;
}) {
  if (!data.length) {
    return <ModuleReportChartEmpty message="No budget data for this filter" />;
  }

  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6B7280" }}
            interval="preserveStartEnd"
          />
          <YAxis
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6B7280" }}
            tickFormatter={(v) => formatValue(Number(v))}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: number) => [formatValue(value)]}
          />
          <Legend />
          <Bar dataKey="budget" fill="#6b7280" radius={[4, 4, 0, 0]} name="Budget" />
          <Bar dataKey="spent" fill="#8061FF" radius={[4, 4, 0, 0]} name="Spent" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BudgetsReports({ workspaceId }: { workspaceId: string }) {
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
    "budgets",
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
    ? ["budgets-report", workspaceId, reportFilters]
    : null;

  const { data, isLoading, isValidating } = useSWR(
    swrKey,
    () => apiClient.getBudgetsReport(workspaceId, reportFilters),
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const { data: eventsData } = useSWR(
    workspaceId ? `budgets-report-events-${workspaceId}` : null,
    () => listEvents(workspaceId, { page_size: 500 }),
  );

  const currency = data?.meta?.currency || "USD";
  const fmtMoney = useCallback(
    (n: number) => formatMoneyCompact(n, currency),
    [currency],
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

  const filterSelects = [
    {
      key: "event",
      label: "Event",
      value: moduleFilters.event || "all",
      options: eventOptions,
      onChange: (v: string) => setModuleFilter("event", v),
    },
    {
      key: "health",
      label: "Health",
      value: moduleFilters.health || "all",
      options: HEALTH_OPTIONS,
      onChange: (v: string) => setModuleFilter("health", v),
    },
  ];

  const drillHref = (extra?: Record<string, string>) =>
    budgetsListHref(workspaceId, reportFilters, extra);

  const onHealthClick = (item: ModuleReportBreakdownItem) => {
    const extra = breakdownKeyToListFilter("health", item.key);
    void router.push(drillHref(extra));
  };

  const kpis = data?.kpis;
  const breakdowns = data?.breakdowns;
  const series = data?.series || [];
  const budgetVsActual = (data?.budget_vs_actual || []).map((row) => ({
    label: row.label,
    budget: row.budget,
    spent: row.spent,
  }));

  const { exportCsv, exportPdf, isExporting } = useModuleReportExport({
    workspaceId,
    module: "budgets",
    reportTitle: "Budgets Report",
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
                event: "all",
                health: "all",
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
          label="Total allocated"
          icon={HiOutlineBanknotes}
          value={fmtMoney(kpis?.total_budget ?? 0)}
        />
        <ModuleReportKpiCard
          label="Total spent"
          icon={HiOutlineScale}
          value={fmtMoney(kpis?.total_spent ?? 0)}
        />
        <ModuleReportKpiCard
          label="Remaining"
          icon={HiOutlineChartPie}
          value={fmtMoney(kpis?.total_remaining ?? 0)}
        />
        <ModuleReportKpiCard
          label="Budgets"
          icon={HiOutlineRectangleStack}
          value={
            <>
              {(kpis?.budget_count ?? 0).toLocaleString()}
              <span className="ml-1 font-medium text-gray-500">
                ({kpis?.utilization_percent ?? 0}% utilized)
              </span>
            </>
          }
        />
      </ModuleReportKpiGrid>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5e7eb] bg-gray-50/50 px-4 py-2.5 text-sm text-gray-600">
        <span>
          {rangeStartStr} – {rangeEndStr}
          {" · "}
          Budgets created in selected period
        </span>
        <ReportDrillLink href={drillHref()} label="All budgets →" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ModuleReportChartCard
          title="By health"
          icon={PieChartIcon}
          action={<ReportDrillLink href={drillHref()} label="All budgets →" />}
        >
          <ReportDonutChart
            data={breakdowns?.by_health || []}
            onSegmentClick={onHealthClick}
            valueLabel="Budgets"
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard title="Budget vs spent by event" icon={BarChart3}>
          <BudgetVsActualChart data={budgetVsActual} formatValue={fmtMoney} />
        </ModuleReportChartCard>

        <ModuleReportChartCard
          title="Budgets created over time"
          icon={BarChart3}
          className="lg:col-span-2"
        >
          <ReportTimeSeriesChart
            data={series}
            valueLabel="Budgets"
          />
        </ModuleReportChartCard>
      </div>
    </ModuleReportShell>
  );
}
