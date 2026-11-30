// @ts-nocheck
import { memo } from "react";
import Link from "next/link";
import { workspacePath } from "@/lib/workspacePath";
import {
  dashboardDemosReportHref,
  dashboardExpensesReportHref,
  dashboardInsightsHref,
  dashboardLeadsReportHref,
} from "./dashboardDrillLinks";

function MetricCell({ label, value, href, hint }) {
  const content = (
    <div className="min-w-0 px-3 py-2 sm:px-4">
      <p className="truncate text-[11px] font-medium text-gray-500">{label}</p>
      <p className="mt-0.5 text-base font-semibold tabular-nums text-gray-900 sm:text-lg">
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 truncate text-[10px] text-gray-400">{hint}</p>
      ) : null}
    </div>
  );

  if (!href) return content;
  return (
    <Link href={href} className="block min-w-0 transition-colors hover:bg-gray-50/80">
      {content}
    </Link>
  );
}

function DashboardMetricsStrip({
  workspaceId,
  filters,
  totalContacts = 0,
  qualified = 0,
  winRatePercent = 0,
  pendingCount = 0,
  conversionRatePercent = 0,
  noShowRatePercent = 0,
  newAttendees = 0,
  returningAttendees = 0,
  audienceAvailable = false,
  loading,
}) {
  if (loading) {
    return (
      <div className="h-[72px] w-full animate-pulse rounded-2xl border border-gray-200/80 bg-gray-100/80" />
    );
  }

  const contactsHref = workspaceId
    ? workspacePath(workspaceId, "/leads")
    : undefined;
  const leadsHref =
    workspaceId && filters
      ? dashboardLeadsReportHref(workspaceId, filters)
      : undefined;
  const expensesHref =
    workspaceId && filters
      ? dashboardExpensesReportHref(workspaceId, filters)
      : undefined;
  const demosHref =
    workspaceId && filters
      ? dashboardDemosReportHref(workspaceId, filters)
      : undefined;
  const insightsHref =
    workspaceId && filters
      ? dashboardInsightsHref(workspaceId, filters)
      : undefined;

  const items = [
    {
      label: "Total contacts",
      value: totalContacts.toLocaleString(),
      href: contactsHref,
      hint: "All time · people",
    },
    { label: "Qualified", value: qualified.toLocaleString(), href: leadsHref },
    { label: "Win rate", value: `${winRatePercent}%`, href: leadsHref },
    { label: "Pending approvals", value: pendingCount.toLocaleString(), href: expensesHref },
    { label: "Demo conversion", value: `${conversionRatePercent}%`, href: demosHref },
    { label: "No-show rate", value: `${noShowRatePercent}%`, href: demosHref },
  ];

  if (audienceAvailable) {
    items.push({
      label: "New / returning",
      value: `${newAttendees.toLocaleString()} / ${returningAttendees.toLocaleString()}`,
      href: leadsHref,
    });
  }

  const colClass =
    items.length >= 7
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-7"
      : items.length >= 6
        ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
        : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5";

  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-2.5">
        <p className="text-xs font-medium text-gray-600">At a glance</p>
        {insightsHref ? (
          <Link
            href={insightsHref}
            className="text-xs font-medium text-[#8061FF] hover:underline"
          >
            Full insights →
          </Link>
        ) : null}
      </div>
      <div className={`grid gap-px bg-gray-100 ${colClass}`}>
        {items.map((item) => (
          <div key={item.label} className="bg-white">
            <MetricCell {...item} />
          </div>
        ))}
      </div>
    </div>
  );
}

export default memo(DashboardMetricsStrip);
