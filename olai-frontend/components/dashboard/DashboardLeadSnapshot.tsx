// @ts-nocheck
import { memo } from "react";
import { useRouter } from "next/router";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import {
  ReportBarChart,
  ReportDonutChart,
} from "@/components/reports/charts/report-charts";
import DashboardMiniChartCard, {
  DashboardMiniChartSkeleton,
} from "./DashboardMiniChartCard";
import {
  dashboardLeadBreakdownHref,
  dashboardLeadsReportHref,
} from "./dashboardDrillLinks";

function DashboardLeadSnapshot({
  workspaceId,
  filters,
  leadStatus = [],
  leadSource = [],
  loading,
}) {
  const router = useRouter();

  if (loading) {
    return (
      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        <DashboardMiniChartSkeleton />
        <DashboardMiniChartSkeleton />
      </div>
    );
  }

  const reportsHref =
    workspaceId && filters
      ? dashboardLeadsReportHref(workspaceId, filters)
      : undefined;

  const onStatusClick = (item) => {
    if (!workspaceId || !filters) return;
    void router.push(
      dashboardLeadBreakdownHref(workspaceId, filters, "status", item.key),
    );
  };

  const onSourceClick = (item) => {
    if (!workspaceId || !filters) return;
    void router.push(
      dashboardLeadBreakdownHref(workspaceId, filters, "source", item.key),
    );
  };

  return (
    <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
      <DashboardMiniChartCard
        title="Lead status"
        icon={PieChartIcon}
        href={reportsHref}
        linkLabel="Leads report →"
      >
        <p className="mb-3 text-xs text-gray-500">
          Pipeline mix for the selected period. Click a segment to filter leads.
        </p>
        <ReportDonutChart
          data={leadStatus}
          valueLabel="Leads"
          onSegmentClick={workspaceId && filters ? onStatusClick : undefined}
        />
      </DashboardMiniChartCard>

      <DashboardMiniChartCard
        title="Lead source"
        icon={BarChart3}
        href={reportsHref}
        linkLabel="Leads report →"
      >
        <p className="mb-3 text-xs text-gray-500">
          Where captured leads came from. Click a bar to filter leads.
        </p>
        <ReportBarChart
          data={leadSource}
          valueLabel="Leads"
          onBarClick={workspaceId && filters ? onSourceClick : undefined}
        />
      </DashboardMiniChartCard>
    </div>
  );
}

export default memo(DashboardLeadSnapshot);
