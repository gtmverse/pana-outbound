// @ts-nocheck
import { memo, useMemo } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { ReportDonutChart } from "@/components/reports/charts/report-charts";

const TEAL = "#0d9488";
const AMBER = "#d97706";

function CrmImportsTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold text-gray-900">{label}</p>
      {payload.map((entry) => (
        <p key={entry.dataKey} style={{ color: entry.color }} className="my-0.5">
          {entry.name}: {entry.value}
        </p>
      ))}
    </div>
  );
}

/**
 * Separate CRM-imported analytics — not mixed into capture totals.
 */
function DashboardCrmImportsCard({ data, loading }) {
  const chartRows = useMemo(() => {
    if (!data?.chartLabels?.length) return [];
    return data.chartLabels.map((label, i) => ({
      label,
      crmLeads: data.dailyCrmLeads?.[i] ?? 0,
      crmDemos: data.dailyCrmDemos?.[i] ?? 0,
    }));
  }, [data]);

  const totalLeads = data?.totalLeads ?? 0;
  const totalDemos = data?.totalDemos ?? 0;
  const bySource = data?.bySource ?? [];
  const empty = !loading && totalLeads === 0 && totalDemos === 0;

  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white shadow-sm">
      <div className="border-b border-gray-100 px-5 py-4 sm:px-6">
        <h3 className="text-sm font-semibold text-gray-900">CRM imports</h3>
        <p className="mt-0.5 text-xs text-gray-500">
          HubSpot, Pipedrive, and other synced contacts — not included in lead
          totals above
        </p>
      </div>
      <div className="px-5 py-4 sm:px-6">
        {loading && !data ? (
          <div className="h-[220px] animate-pulse rounded-xl bg-gray-100" />
        ) : empty ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <p className="text-sm font-semibold text-gray-900">
              No CRM imports in this period
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Synced contacts will show here separately from event captures.
            </p>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div>
              <div className="mb-3 flex flex-wrap gap-4 text-sm">
                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    CRM leads
                  </p>
                  <p className="text-lg font-semibold tabular-nums text-gray-900">
                    {totalLeads.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    CRM demos
                  </p>
                  <p className="text-lg font-semibold tabular-nums text-gray-900">
                    {totalDemos.toLocaleString()}
                  </p>
                </div>
              </div>
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <ComposedChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: "#9ca3af" }}
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 10, fill: "#9ca3af" }}
                      tickLine={false}
                      axisLine={false}
                      width={28}
                    />
                    <Tooltip content={<CrmImportsTooltip />} />
                    <Line
                      type="monotone"
                      dataKey="crmLeads"
                      name="CRM leads"
                      stroke={TEAL}
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="crmDemos"
                      name="CRM demos"
                      stroke={AMBER}
                      strokeWidth={2}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">
                By CRM source
              </p>
              {bySource.length ? (
                <ReportDonutChart data={bySource} />
              ) : (
                <p className="py-8 text-center text-xs text-gray-400">
                  No source breakdown
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(DashboardCrmImportsCard);
