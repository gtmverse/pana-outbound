// @ts-nocheck
import { memo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import { formatWorkspaceCurrency } from "@/lib/formatWorkspaceCurrency";
import { dashboardExpensesReportHref } from "./dashboardDrillLinks";
import DashboardMiniChartCard, {
  DashboardMiniChartSkeleton,
} from "./DashboardMiniChartCard";

const tooltipStyle = {
  backgroundColor: "#fff",
  borderRadius: "8px",
  border: "1px solid #e5e7eb",
  fontSize: "12px",
};

function DashboardBudgetVsActualCard({
  workspaceId,
  filters,
  rows = [],
  currency = "USD",
  loading,
}) {
  const formatValue = (value) => formatWorkspaceCurrency(value, currency);

  if (loading) {
    return <DashboardMiniChartSkeleton className="min-h-[300px]" />;
  }

  const chartData = rows.map((row) => ({
    label: row.label,
    budget: row.budget ?? 0,
    spent: row.spent ?? 0,
  }));

  return (
    <DashboardMiniChartCard
      title="Budget vs actual"
      icon={BarChart3}
      href={
        workspaceId && filters
          ? dashboardExpensesReportHref(workspaceId, filters)
          : undefined
      }
      linkLabel="Expenses report →"
    >
      <p className="mb-3 text-xs text-gray-500">
        Top events by spend against allocated budget.
      </p>
      {chartData.length === 0 ? (
        <p className="py-12 text-center text-sm text-gray-500">
          No budget data for the current filters.
        </p>
      ) : (
        <div className="h-[200px] w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                formatter={(value) => [formatValue(Number(value))]}
              />
              <Legend />
              <Bar
                dataKey="budget"
                fill="#9ca3af"
                radius={[4, 4, 0, 0]}
                name="Budget"
              />
              <Bar
                dataKey="spent"
                fill="#8061FF"
                radius={[4, 4, 0, 0]}
                name="Spent"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </DashboardMiniChartCard>
  );
}

export default memo(DashboardBudgetVsActualCard);
