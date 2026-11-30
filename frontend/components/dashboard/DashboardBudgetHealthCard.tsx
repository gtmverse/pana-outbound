// @ts-nocheck
import { memo } from "react";
import { PieChart as PieChartIcon } from "lucide-react";
import { ReportDonutChart } from "@/components/reports/charts/report-charts";
import { dashboardBudgetsReportHref } from "./dashboardDrillLinks";
import DashboardMiniChartCard, {
  DashboardMiniChartSkeleton,
} from "./DashboardMiniChartCard";

function DashboardBudgetHealthCard({
  workspaceId,
  filters,
  byHealth = [],
  utilizationPercent = 0,
  loading,
}) {
  if (loading) {
    return <DashboardMiniChartSkeleton className="min-h-[320px]" />;
  }

  const hasData = byHealth.some((row) => (row.count ?? 0) > 0);

  return (
    <DashboardMiniChartCard
      title="Budget health"
      icon={PieChartIcon}
      href={
        workspaceId && filters
          ? dashboardBudgetsReportHref(workspaceId, filters)
          : undefined
      }
      linkLabel="Budgets report →"
    >
      <p className="mb-3 text-xs text-gray-500">
        Budgets created in the selected period.{" "}
        {hasData ? `${utilizationPercent}% avg utilization.` : ""}
      </p>
      <ReportDonutChart data={byHealth} valueLabel="Budgets" />
    </DashboardMiniChartCard>
  );
}

export default memo(DashboardBudgetHealthCard);
