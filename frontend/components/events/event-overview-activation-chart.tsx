import useSWR from "swr";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { HiOutlineChartPie } from "react-icons/hi2";

import {
  getEventActivationLeadStats,
  type ActivationLeadStats,
} from "@/lib/eventActivationsService";
import { cn } from "@/lib/utils";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
} from "@/lib/record-detail-ui";
import { SectionLoader } from "@/components/ui/loader";

interface EventOverviewActivationChartProps {
  workspaceId: string;
  eventId: string;
}

function chartFill(index: number, color?: string | null) {
  if (color && /^#[0-9A-Fa-f]{6}$/.test(color)) return color;
  const fallback = [
    "#0D9488",
    "#2563EB",
    "#EA580C",
    "#7C3AED",
    "#DB2777",
    "#475569",
  ];
  return fallback[index % fallback.length];
}

export default function EventOverviewActivationChart({
  workspaceId,
  eventId,
}: EventOverviewActivationChartProps) {
  const { data, error, isLoading } = useSWR<ActivationLeadStats>(
    workspaceId && eventId
      ? ["event-activation-lead-stats", workspaceId, eventId]
      : null,
    () => getEventActivationLeadStats(workspaceId, eventId),
  );

  const slices = (data?.activations || []).filter(
    (row) => (row.lead_count || 0) > 0,
  );
  const chartData = slices.map((row, index) => ({
    name: row.name,
    value: row.lead_count,
    fill: chartFill(index, row.color),
  }));

  return (
    <section className={recordDetailCardClass}>
      <div
        className={cn(
          "flex items-center justify-between px-4 py-3",
          recordDetailCardHeaderClass,
        )}
      >
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <HiOutlineChartPie className="h-4 w-4 text-gray-400 dark:text-gray-500" aria-hidden />
          Activities vs leads
        </h3>
      </div>
      <div className="px-4 py-3">
        {isLoading ? (
          <div className="py-8">
            <SectionLoader className="py-0" />
          </div>
        ) : error ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Could not load activity stats</p>
        ) : !chartData.length ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No identified leads from activities yet. Link QRs to activities and
            capture email (gate or form) to populate this chart.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-center">
            <div className="h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={72}
                    paddingAngle={2}
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--card, #fff)",
                      color: "var(--foreground, #000)",
                      borderRadius: "8px",
                      border: "1px solid var(--border, #e5e7eb)",
                      fontSize: "12px",
                    }}
                    formatter={(value: number) => [value, "Leads"]}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400">Identified leads</span>
                <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                  {data?.total_identified_leads || 0}
                </span>
              </div>
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-gray-500">
                  Multi-activity (visited 2+)
                </span>
                <span className="font-semibold tabular-nums text-gray-900">
                  {data?.multi_activity_leads || 0}
                </span>
              </div>
              <ul className="mt-3 max-h-36 space-y-1.5 overflow-y-auto">
                {slices.map((row, index) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: chartFill(index, row.color),
                        }}
                      />
                      <span className="truncate text-gray-700">{row.name}</span>
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-gray-900">
                      {row.lead_count}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
