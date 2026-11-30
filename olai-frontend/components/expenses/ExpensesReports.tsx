// @ts-nocheck
import { useMemo, useCallback } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import {
  HiOutlineBanknotes,
  HiOutlineCheckCircle,
  HiOutlineClock,
  HiOutlineReceiptPercent,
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
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import expenseService from "@/lib/expenseService";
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
  expensesListHref,
} from "@/components/reports/lib/expenses-report-query";
import type { ModuleReportBreakdownItem } from "@/components/reports/lib/module-report-types";
import { getPresetRange } from "@/lib/dashboardDateRange";

const FILTER_KEYS = ["status", "category", "event"];

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "pending", label: "Pending approval" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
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
          <Bar dataKey="spent" fill="#8061FF" radius={[4, 4, 0, 0]} name="Actual spent" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ExpensesReports({ workspaceId }: { workspaceId: string }) {
  const { data: me } = useSWR("user-profile", () => apiClient.getMe());
  const isTeamPlan = Boolean(me) && getPlanSegmentFromMe(me) === "team";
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
    "expenses",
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
    ? ["expenses-report", workspaceId, reportFilters]
    : null;

  const { data, isLoading, isValidating } = useSWR(
    swrKey,
    () => apiClient.getExpensesReport(workspaceId, reportFilters),
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const { data: eventsData } = useSWR(
    workspaceId ? `expenses-report-events-${workspaceId}` : null,
    () => listEvents(workspaceId, { page_size: 500 }),
  );

  const { data: categoriesRaw } = useSWR(
    workspaceId ? `expenses-report-categories-${workspaceId}` : null,
    () => expenseService.getCategories(workspaceId),
  );

  const currency = data?.meta?.currency || "USD";
  const fmtMoney = useCallback(
    (n: number) => formatMoneyCompact(n, currency),
    [currency],
  );

  const categoryOptions = useMemo(() => {
    const rows = Array.isArray(categoriesRaw)
      ? categoriesRaw
      : categoriesRaw?.results || [];
    return [
      { value: "all", label: "All categories" },
      ...rows.map((c: { id: string; name?: string }) => ({
        value: String(c.id),
        label: c.name || "Category",
      })),
    ];
  }, [categoriesRaw]);

  const eventOptions = useMemo(() => {
    const rows = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || [];
    return [
      { value: "all", label: "All events" },
      { value: "none", label: "General (no event)" },
      ...rows.map((ev: { id: string; name?: string }) => ({
        value: String(ev.id),
        label: ev.name || "Event",
      })),
    ];
  }, [eventsData]);

  const filterSelects = [
    {
      key: "status",
      label: "Status",
      value: moduleFilters.status || "all",
      options: STATUS_OPTIONS,
      onChange: (v: string) => setModuleFilter("status", v),
    },
    {
      key: "category",
      label: "Category",
      value: moduleFilters.category || "all",
      options: categoryOptions,
      onChange: (v: string) => setModuleFilter("category", v),
    },
    {
      key: "event",
      label: "Event",
      value: moduleFilters.event || "all",
      options: eventOptions,
      onChange: (v: string) => setModuleFilter("event", v),
    },
  ];

  const drillHref = (extra?: Record<string, string>) =>
    expensesListHref(workspaceId, reportFilters, extra);

  const onBreakdownClick =
    (kind: "status" | "category") => (item: ModuleReportBreakdownItem) => {
      const extra = breakdownKeyToListFilter(kind, item.key);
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

  const exportData =
    !isTeamPlan && data ? { ...data, budget_vs_actual: [] } : data;

  const { exportCsv, exportPdf, isExporting } = useModuleReportExport({
    workspaceId,
    module: "expenses",
    reportTitle: "Expenses Report",
    data: exportData,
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
                category: "all",
                event: "all",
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
          label="Total spend"
          icon={HiOutlineBanknotes}
          value={fmtMoney(kpis?.total_spend ?? 0)}
        />
        <ModuleReportKpiCard
          label="Expenses"
          icon={HiOutlineReceiptPercent}
          value={(kpis?.total_count ?? 0).toLocaleString()}
        />
        <ModuleReportKpiCard
          label="Approved spend"
          icon={HiOutlineCheckCircle}
          value={fmtMoney(kpis?.approved_spend ?? 0)}
        />
        <ModuleReportKpiCard
          label="Pending approval"
          icon={HiOutlineClock}
          value={(kpis?.pending_count ?? 0).toLocaleString()}
        />
      </ModuleReportKpiGrid>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5e7eb] bg-gray-50/50 px-4 py-2.5 text-sm text-gray-600">
        <span>
          {rangeStartStr} – {rangeEndStr}
          {" · "}
          {(kpis?.total_count ?? 0).toLocaleString()} expenses ·{" "}
          {fmtMoney(kpis?.total_spend ?? 0)} total
        </span>
        <ReportDrillLink href={drillHref()} label="All expenses →" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ModuleReportChartCard
          title="Spend by category"
          icon={PieChartIcon}
          action={
            <ReportDrillLink href={drillHref()} label="All expenses →" />
          }
        >
          <ReportDonutChart
            data={breakdowns?.by_category || []}
            onSegmentClick={onBreakdownClick("category")}
            valueLabel="Spend"
            formatValue={fmtMoney}
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard
          title="By status"
          icon={BarChart3}
          action={
            <ReportDrillLink href={drillHref()} label="All expenses →" />
          }
        >
          <ReportBarChart
            data={breakdowns?.by_status || []}
            onBarClick={onBreakdownClick("status")}
            valueLabel="Expenses"
          />
        </ModuleReportChartCard>

        <ModuleReportChartCard title="Spend over time" icon={BarChart3}>
          <ReportTimeSeriesChart
            data={series}
            valueLabel="Spend"
            allowDecimals
            formatValue={fmtMoney}
          />
        </ModuleReportChartCard>

        {isTeamPlan ? (
        <ModuleReportChartCard title="Budget vs actual" icon={BarChart3}>
          <BudgetVsActualChart data={budgetVsActual} formatValue={fmtMoney} />
        </ModuleReportChartCard>
        ) : null}
      </div>
    </ModuleReportShell>
  );
}
