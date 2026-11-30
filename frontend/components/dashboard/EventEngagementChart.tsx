// @ts-nocheck
import { useMemo, memo, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { cn } from "@/lib/utils";
import {
  dashboardDemosListHref,
  dashboardDemosOnDayHref,
  dashboardDemosReportHref,
  dashboardLeadsListHref,
  dashboardLeadsOnDayHref,
  dashboardLeadsReportHref,
} from "./dashboardDrillLinks";

const BLUE = "#2563eb";
const PURPLE = "#9333ea";

const TOOLTIP_STYLE = {
  borderRadius: "12px",
  border: "1px solid #e5e7eb",
  fontSize: "12px",
  padding: "10px 12px",
  backgroundColor: "#fff",
  boxShadow:
    "0 10px 15px -3px rgb(0 0 0 / 0.08), 0 4px 6px -4px rgb(0 0 0 / 0.06)",
};

function EngagementTooltip({ active, payload, label, showLeads, showDemos }) {
  if (!active || !payload?.length) return null;

  const leadsEntry = showLeads
    ? payload.find((entry) => entry.dataKey === "leads")
    : null;
  const demosEntry = showDemos
    ? payload.find((entry) => entry.dataKey === "demos")
    : null;

  return (
    <div style={TOOLTIP_STYLE}>
      <p style={{ fontWeight: 600, color: "#111827", margin: "0 0 6px" }}>
        {label}
      </p>
      {leadsEntry != null && (
        <p style={{ color: BLUE, margin: "4px 0" }}>Leads : {leadsEntry.value}</p>
      )}
      {demosEntry != null && (
        <p style={{ color: PURPLE, margin: "4px 0" }}>
          Demos : {demosEntry.value}
        </p>
      )}
      <p style={{ color: "#9ca3af", margin: "8px 0 0", fontSize: "11px" }}>
        Click chart point to view that day
      </p>
    </div>
  );
}

function LegendToggle({ label, color, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium shadow-sm transition-all",
        active
          ? "border-gray-200 bg-white text-gray-800"
          : "border-gray-100 bg-gray-50 text-gray-400 line-through",
      )}
      aria-pressed={active}
    >
      <span
        className={cn("h-2 w-2 rounded-full", !active && "opacity-40")}
        style={{ backgroundColor: color }}
      />
      {label}
    </button>
  );
}

function EventEngagementChart({ data, loading, workspaceId, filters }) {
  const router = useRouter();
  const [series, setSeries] = useState({ leads: true, demos: true });
  const showLeads = series.leads;
  const showDemos = series.demos;

  const chartData = useMemo(() => {
    const n = data?.dailyLeads?.length ?? 0;
    if (!n || !data) return [];
    const labels = data.chartLabels;
    const start = data.rangeStartStr;
    const days = listDaysBetween(start, data.rangeEndStr);
    return data.dailyLeads.map((leads, i) => ({
      day: labels?.[i] ?? `${i + 1}`,
      dayYmd: days[i] ?? "",
      leads,
      demos: data.dailyDemos?.[i] ?? 0,
    }));
  }, [data]);

  const maxVal = useMemo(() => {
    if (!chartData.length) return 1;
    return Math.max(
      1,
      ...chartData.flatMap((d) => {
        const values = [];
        if (showLeads) values.push(Number(d.leads) || 0);
        if (showDemos) values.push(Number(d.demos) || 0);
        return values.length ? values : [0];
      }),
    );
  }, [chartData, showLeads, showDemos]);

  const toggleSeries = useCallback((key) => {
    setSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.leads && !next.demos) return prev;
      return next;
    });
  }, []);

  const leadsListHref =
    workspaceId && filters
      ? dashboardLeadsListHref(workspaceId, filters)
      : undefined;
  const leadsReportHref =
    workspaceId && filters
      ? dashboardLeadsReportHref(workspaceId, filters)
      : undefined;
  const demosListHref =
    workspaceId && filters
      ? dashboardDemosListHref(workspaceId, filters)
      : undefined;
  const demosReportHref =
    workspaceId && filters
      ? dashboardDemosReportHref(workspaceId, filters)
      : undefined;

  const onChartClick = useCallback(
    (state) => {
      if (!workspaceId || !filters || !state?.activePayload?.length) return;
      const point = state.activePayload[0]?.payload;
      if (!point?.dayYmd) return;

      const leadsVal = Number(point.leads) || 0;
      const demosVal = Number(point.demos) || 0;

      if (showLeads && !showDemos && leadsVal > 0) {
        void router.push(
          dashboardLeadsOnDayHref(workspaceId, filters, point.dayYmd),
        );
        return;
      }
      if (showDemos && !showLeads && demosVal > 0) {
        void router.push(
          dashboardDemosOnDayHref(workspaceId, filters, point.dayYmd),
        );
        return;
      }
      if (leadsVal >= demosVal && leadsVal > 0) {
        void router.push(
          dashboardLeadsOnDayHref(workspaceId, filters, point.dayYmd),
        );
        return;
      }
      if (demosVal > 0) {
        void router.push(
          dashboardDemosOnDayHref(workspaceId, filters, point.dayYmd),
        );
      }
    },
    [workspaceId, filters, router, showLeads, showDemos],
  );

  if (loading || !data) {
    return (
      <div className="min-h-[380px] rounded-2xl border border-gray-200/80 bg-white p-6 shadow-sm animate-pulse" />
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200/80 dark:border-border bg-white dark:bg-card shadow-sm">
      <div className="flex flex-col gap-4 border-b border-gray-100 dark:border-border bg-gradient-to-r from-slate-50/90 to-white dark:from-card dark:to-card px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-gray-900 dark:text-foreground">
            Event engagement overview
          </h3>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-muted-foreground">
            Daily leads and demo activity for your filters
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <LegendToggle
              label="Leads captured"
              color={BLUE}
              active={showLeads}
              onClick={() => toggleSeries("leads")}
            />
            <LegendToggle
              label="Demo bookings"
              color={PURPLE}
              active={showDemos}
              onClick={() => toggleSeries("demos")}
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
            {leadsListHref ? (
              <Link
                href={leadsListHref}
                className="font-medium text-[#8061FF] hover:underline"
              >
                View leads →
              </Link>
            ) : null}
            {leadsReportHref ? (
              <Link
                href={leadsReportHref}
                className="font-medium text-[#8061FF] hover:underline"
              >
                Leads report →
              </Link>
            ) : null}
            {demosReportHref ? (
              <Link
                href={demosReportHref}
                className="font-medium text-[#8061FF] hover:underline"
              >
                Demos report →
              </Link>
            ) : null}
            {demosListHref ? (
              <Link
                href={demosListHref}
                className="font-medium text-gray-500 hover:text-[#8061FF] hover:underline"
              >
                All demos →
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      <div className="h-[360px] min-h-[300px] w-full cursor-pointer px-2 pb-2 pt-4 sm:px-4">
        {chartData.length === 0 ? (
          <p className="py-20 text-center text-sm text-gray-500">
            No activity in this period.
          </p>
        ) : !showLeads && !showDemos ? (
          <p className="py-20 text-center text-sm text-gray-500">
            Select at least one series to display.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <ComposedChart
              data={chartData}
              margin={{ top: 12, right: 12, left: -8, bottom: 8 }}
              onClick={onChartClick}
            >
              <defs>
                <linearGradient id="fillLeads" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={BLUE} stopOpacity={0.2} />
                  <stop offset="100%" stopColor={BLUE} stopOpacity={0} />
                </linearGradient>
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
                domain={[0, Math.ceil(maxVal * 1.08)]}
              />
              <Tooltip
                content={
                  <EngagementTooltip showLeads={showLeads} showDemos={showDemos} />
                }
              />
              {showLeads ? (
                <>
                  <Area
                    type="monotone"
                    dataKey="leads"
                    stroke="none"
                    fill="url(#fillLeads)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="leads"
                    stroke={BLUE}
                    strokeWidth={2.25}
                    dot={false}
                    activeDot={{ r: 5, strokeWidth: 0 }}
                    name="Leads captured"
                  />
                </>
              ) : null}
              {showDemos ? (
                <Line
                  type="monotone"
                  dataKey="demos"
                  stroke={PURPLE}
                  strokeWidth={2.25}
                  dot={false}
                  activeDot={{ r: 5, strokeWidth: 0 }}
                  name="Demo bookings"
                />
              ) : null}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}

function listDaysBetween(startStr, endStr) {
  if (!startStr || !endStr) return [];
  const start = new Date(`${startStr}T12:00:00`);
  const end = new Date(`${endStr}T12:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const days = [];
  const cur = new Date(start);
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    days.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return days;
}

export default memo(EventEngagementChart);
