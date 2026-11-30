// @ts-nocheck
import { memo, useMemo } from "react";
import Link from "next/link";
import { Target } from "lucide-react";
import { workspacePath } from "@/lib/workspacePath";
import { dashboardInsightsHref } from "./dashboardDrillLinks";

function goalLabel(pct) {
  if (pct == null) return "—";
  return `${Math.round(pct)}%`;
}

function goalTone(pct) {
  if (pct == null) return "text-gray-400";
  if (pct >= 100) return "text-emerald-600";
  if (pct >= 50) return "text-amber-600";
  return "text-gray-700";
}

function DashboardEventGoalsCard({ workspaceId, filters, events = [], loading }) {
  const topEvents = useMemo(() => {
    return [...events]
      .filter((row) => (row.expected_leads ?? 0) > 0)
      .sort((a, b) => (b.goal_pct ?? 0) - (a.goal_pct ?? 0))
      .slice(0, 5);
  }, [events]);

  if (loading) {
    return (
      <div className="h-[280px] animate-pulse rounded-2xl border border-gray-200/80 bg-gray-100/80" />
    );
  }

  const insightsHref =
    workspaceId && filters
      ? dashboardInsightsHref(workspaceId, filters)
      : "#";

  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-5 py-4">
        <h3 className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-900">
          <Target className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          Event goal progress
        </h3>
        <Link
          href={insightsHref}
          className="shrink-0 text-xs font-medium text-[#8061FF] hover:underline"
        >
          Full insights →
        </Link>
      </div>

      {topEvents.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-gray-500">
          No events with lead goals in this period.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[320px] text-left text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-xs text-gray-500">
                <th className="px-5 py-2.5 font-medium">Event</th>
                <th className="px-3 py-2.5 font-medium text-right">Leads</th>
                <th className="px-5 py-2.5 font-medium text-right">Goal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {topEvents.map((row) => {
                const href = workspaceId
                  ? workspacePath(workspaceId, `/${row.id}`)
                  : "#";
                return (
                  <tr key={row.id} className="hover:bg-gray-50/80">
                    <td className="max-w-[200px] truncate px-5 py-2.5 font-medium text-gray-900">
                      <Link href={href} className="hover:text-primary hover:underline">
                        {row.name || "Event"}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">
                      {(row.leads_count ?? 0).toLocaleString()}
                      <span className="text-gray-400">
                        {" "}
                        / {(row.expected_leads ?? 0).toLocaleString()}
                      </span>
                    </td>
                    <td
                      className={`px-5 py-2.5 text-right font-semibold tabular-nums ${goalTone(row.goal_pct)}`}
                    >
                      {goalLabel(row.goal_pct)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default memo(DashboardEventGoalsCard);
