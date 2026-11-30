// @ts-nocheck
import { memo, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Activity } from "lucide-react";

const SERIES = [
  { key: "leads", label: "Leads", color: "#2563eb" },
  { key: "views", label: "Card views", color: "#8b5cf6" },
  { key: "scans", label: "Card scans", color: "#0ea5e9" },
  { key: "downloads", label: "Contacts", color: "#10b981" },
  { key: "taps", label: "Link taps", color: "#ec4899" },
];

function InsightsActivityChart({ data, loading }) {
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    SERIES.reduce((acc, s) => ({ ...acc, [s.key]: true }), {} as any),
  );

  const chartData = useMemo(() => {
    if (!data?.labels?.length) return [];
    return data.labels.map((label, i) => ({
      day: label,
      leads: data.leads?.[i] ?? 0,
      views: data.views?.[i] ?? 0,
      scans: data.scans?.[i] ?? 0,
      downloads: data.downloads?.[i] ?? 0,
      taps: data.taps?.[i] ?? 0,
    }));
  }, [data]);

  const empty = chartData.length === 0;
  const hasAny = chartData.some((row) =>
    SERIES.some((s) => (row[s.key] || 0) > 0),
  );

  if (loading && !data) {
    return (
      <div className="min-h-[420px] rounded-2xl border border-gray-200/80 bg-white p-6 shadow-sm animate-pulse" />
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200/80 dark:border-border bg-white dark:bg-card shadow-sm">
      <div className="flex flex-col gap-4 border-b border-gray-100 dark:border-border bg-gradient-to-r from-slate-50/90 to-white dark:from-card dark:to-card px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-gray-900 dark:text-foreground">
            <Activity className="w-4 h-4 text-primary" />
            Activity over time
          </h3>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-muted-foreground">
            Daily leads, views, scans, contact saves and link taps.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {SERIES.map((s) => {
            const on = !!enabled[s.key];
            return (
              <button
                key={s.key}
                type="button"
                onClick={() =>
                  setEnabled((prev) => ({ ...prev, [s.key]: !prev[s.key] }))
                }
                className={`group inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  on
                    ? "border-gray-200 dark:border-border bg-white dark:bg-card text-gray-700 dark:text-foreground shadow-sm"
                    : "border-gray-200 dark:border-border bg-gray-50 dark:bg-muted text-gray-400 dark:text-muted-foreground"
                }`}
                aria-pressed={on}
              >
                <span
                  className={`h-2 w-2 rounded-full ${on ? "" : "opacity-40"}`}
                  style={{ backgroundColor: s.color }}
                />
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="h-[380px] min-h-[320px] w-full px-2 pb-2 pt-4 sm:px-4">
        {empty || !hasAny ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-6">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
              <Activity className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-gray-900">
              No activity yet in this window
            </p>
            <p className="text-xs text-gray-500 mt-1 max-w-sm">
              As your team captures leads, shares cards, and visitors engage,
              this chart will fill up.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 12, right: 16, left: -8, bottom: 8 }}
            >
              <defs>
                {SERIES.map((s) => (
                  <linearGradient
                    key={s.key}
                    id={`insights-${s.key}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(156, 163, 175, 0.25)"
                vertical={false}
              />
              <XAxis
                dataKey="day"
                tick={{ fontSize: 11, fill: "#9ca3af" }}
                tickLine={false}
                axisLine={{ stroke: "rgba(156, 163, 175, 0.25)" }}
                interval="preserveStartEnd"
                minTickGap={28}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#6b7280" }}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                width={36}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: "12px",
                  border: "1px solid #e5e7eb",
                  fontSize: "12px",
                  boxShadow:
                    "0 10px 15px -3px rgb(0 0 0 / 0.08), 0 4px 6px -4px rgb(0 0 0 / 0.06)",
                }}
                labelStyle={{ fontWeight: 600, color: "#111827" }}
              />
              <Legend
                verticalAlign="top"
                align="right"
                height={0}
                wrapperStyle={{ display: "none" }}
              />
              {SERIES.map((s) =>
                enabled[s.key] ? (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    stroke={s.color}
                    strokeWidth={2}
                    fill={`url(#insights-${s.key})`}
                    isAnimationActive={false}
                    activeDot={{ r: 4 }}
                  />
                ) : null,
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}

export default memo(InsightsActivityChart);
