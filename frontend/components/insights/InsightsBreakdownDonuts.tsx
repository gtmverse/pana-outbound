// @ts-nocheck
import { memo, useMemo } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";
import { PieChart as PieIcon } from "lucide-react";

const PALETTE = [
  "#6366f1",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#14b8a6",
  "#ef4444",
  "#64748b",
];

function BreakdownDonut({ title, helper, rows, loading }) {
  const data = useMemo(
    () =>
      (rows || []).map((row, i) => ({
        name: row.label || row.key || "Other",
        value: Number(row.count || 0),
        color: PALETTE[i % PALETTE.length],
      })),
    [rows],
  );
  const total = data.reduce((acc, d) => acc + d.value, 0);

  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white shadow-sm">
      <div className="border-b border-gray-100 px-6 py-4">
        <h4 className="inline-flex items-center gap-2 text-sm font-semibold text-gray-900">
          <PieIcon className="w-4 h-4 text-primary" />
          {title}
        </h4>
        {helper ? (
          <p className="mt-0.5 text-xs text-gray-500">{helper}</p>
        ) : null}
      </div>
      <div className="px-6 py-5">
        {loading && !rows ? (
          <div className="h-[220px] animate-pulse rounded-xl bg-gray-100" />
        ) : total === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-10">
            <p className="text-sm font-semibold text-gray-900">
              Nothing to show yet
            </p>
            <p className="text-xs text-gray-500 mt-1">
              We'll bucket this chart as activity comes in.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="relative h-[180px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={54}
                    outerRadius={80}
                    paddingAngle={1.5}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {data.map((d, i) => (
                      <Cell key={i} fill={d.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #e5e7eb",
                      fontSize: "12px",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-bold text-gray-900">
                  {total.toLocaleString()}
                </span>
                <span className="text-[11px] text-gray-500">total</span>
              </div>
            </div>
            <ul className="space-y-2">
              {data.slice(0, 6).map((d) => {
                const pct = total > 0 ? Math.round((d.value / total) * 100) : 0;
                return (
                  <li
                    key={d.name}
                    className="flex items-center justify-between text-xs text-gray-700"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: d.color }}
                      />
                      <span className="truncate">{d.name}</span>
                    </span>
                    <span className="tabular-nums font-medium text-gray-900">
                      {d.value.toLocaleString()}{" "}
                      <span className="text-gray-400 font-normal">({pct}%)</span>
                    </span>
                  </li>
                );
              })}
              {data.length > 6 ? (
                <li className="text-[11px] text-gray-400">
                  +{data.length - 6} more
                </li>
              ) : null}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function InsightsBreakdownDonuts({ data, loading }) {
  const lead_source = data?.lead_source || [];
  const lead_status = data?.lead_status || [];
  const view_source = data?.view_source || [];
  const crm_by_source = data?.crm_by_source || [];

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="grid w-full grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        <BreakdownDonut
          title="Lead source"
          helper="Event capture only — CRM syncs are separate below"
          rows={lead_source}
          loading={loading}
        />
        <BreakdownDonut
          title="Lead status"
          helper="Pipeline status mix for captured leads"
          rows={lead_status}
          loading={loading}
        />
        <BreakdownDonut
          title="Card view source"
          helper="How visitors reached your public cards"
          rows={view_source}
          loading={loading}
        />
      </div>
      <BreakdownDonut
        title="CRM imports by source"
        helper="Synced contacts (HubSpot, Pipedrive, etc.) — not in lead totals"
        rows={crm_by_source}
        loading={loading}
      />
    </div>
  );
}

export default memo(InsightsBreakdownDonuts);
