// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import { apiClient } from "@/lib/apiClient";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  eachDayOfInterval,
  format,
  parseISO,
  startOfDay,
  subDays,
} from "date-fns";
import { InlineLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";

interface AnalyticsTabProps {
  workspaceId: string;
  formId: string;
}

type ChartRange = 7 | 30 | 90 | "all";

const CHART_RANGES: { value: ChartRange; label: string }[] = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: "all", label: "All time" },
];

const CHART_BAR_TOP = "#a78bfa";
const CHART_BAR_BOTTOM = "#6d28d9";
const CHART_BAR_HOVER = "rgba(109, 40, 217, 0.08)";

function formatWeekTrend(current: number, previous: number): string | null {
  if (current === 0 && previous === 0) return null;
  if (previous === 0) return current > 0 ? "Up from last week" : null;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return "Same as last week";
  return pct > 0 ? `+${pct}% vs last week` : `${pct}% vs last week`;
}

function dateKey(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  const s = String(raw);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function buildDailySeries(
  timeline: { date?: string; count?: number }[],
  range: ChartRange,
) {
  const counts = new Map<string, number>();
  for (const row of timeline) {
    const key = dateKey(row.date);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + Number(row.count ?? 0));
  }

  const today = startOfDay(new Date());
  let start: Date;

  if (range === "all") {
    const keys = [...counts.keys()].sort();
    if (keys.length === 0) return [];
    start = startOfDay(parseISO(keys[0]));
  } else {
    start = subDays(today, range - 1);
  }

  const days = eachDayOfInterval({ start, end: today });
  const compactLabels = days.length <= 14;

  return days.map((day) => {
    const key = format(day, "yyyy-MM-dd");
    return {
      rawDate: key,
      label: format(day, compactLabels ? "EEE d" : "MMM d"),
      count: counts.get(key) ?? 0,
    };
  });
}

function Sparkline({ data, stroke, fillId }: { data: { count: number }[]; stroke: string; fillId: string }) {
  const hasActivity = data.some((d) => d.count > 0);
  if (!hasActivity) {
    return (
      <div className="h-8 flex items-end gap-0.5 opacity-30">
        {data.map((_, i) => (
          <div key={i} className="flex-1 h-1 rounded-full bg-gray-200" />
        ))}
      </div>
    );
  }

  return (
    <div className="h-8 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.25} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="count"
            stroke={stroke}
            strokeWidth={1.5}
            fill={`url(#${fillId})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function MetricCard({
  label,
  value,
  sub,
  trend,
  trendPositive,
  sparkline,
}: {
  label: string;
  value: string | number;
  sub?: string;
  trend?: string | null;
  trendPositive?: boolean | null;
  sparkline?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col min-h-[132px] min-w-0">
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-gray-500 truncate">{label}</p>
        <p className="mt-1 text-xl font-semibold tracking-tight text-gray-900 tabular-nums">
          {value}
        </p>
        {sub ? <p className="mt-0.5 text-[11px] text-gray-400 leading-snug">{sub}</p> : null}
        {trend ? (
          <p
            className={cn(
              "mt-1 text-[11px] font-medium",
              trendPositive === true && "text-emerald-600",
              trendPositive === false && "text-red-600",
              trendPositive == null && "text-gray-500",
            )}
          >
            {trend}
          </p>
        ) : (
          <div className="mt-1 h-[15px]" aria-hidden="true" />
        )}
      </div>
      <div className="mt-2 h-8 shrink-0">{sparkline ?? null}</div>
    </div>
  );
}

export default function AnalyticsTab({ workspaceId, formId }: AnalyticsTabProps) {
  const [chartRange, setChartRange] = useState<ChartRange>(30);

  const { data, isLoading } = useSWR(
    workspaceId && formId ? ["form-analytics", workspaceId, formId] : null,
    () => apiClient.getFormAnalytics(workspaceId, formId),
  );

  const chartData = useMemo(
    () => buildDailySeries(data?.timeline ?? [], chartRange),
    [data?.timeline, chartRange],
  );

  const periodTotal = useMemo(
    () => chartData.reduce((sum, d) => sum + d.count, 0),
    [chartData],
  );

  const yMax = useMemo(() => {
    const peak = Math.max(0, ...chartData.map((d) => d.count));
    return Math.max(peak + 1, 4);
  }, [chartData]);

  const barSize = chartData.length <= 10 ? 28 : chartData.length <= 31 ? 14 : 6;

  if (isLoading) {
    return (
      <div className="flex justify-center py-28 bg-slate-50">
        <InlineLoader />
      </div>
    );
  }

  const summary = data?.summary ?? {};
  const submissionsLast7 = summary.submissions_last_7d ?? 0;
  const submissionsPrev7 = summary.submissions_prev_7d ?? 0;
  const spamLast7 = summary.spam_last_7d ?? 0;
  const spamPrev7 = summary.spam_prev_7d ?? 0;

  const submissionTrend = formatWeekTrend(submissionsLast7, submissionsPrev7);
  const spamTrend = formatWeekTrend(spamLast7, spamPrev7);

  const submissionTrendPositive =
    submissionTrend == null
      ? null
      : submissionsLast7 > submissionsPrev7
        ? true
        : submissionsLast7 < submissionsPrev7
          ? false
          : null;

  const spamTrendPositive =
    spamTrend == null
      ? null
      : spamLast7 > spamPrev7
        ? true
        : spamLast7 < spamPrev7
          ? false
          : null;

  const hasAnyResponses = (data?.submission_count ?? 0) > 0;

  return (
    <div className="min-h-full bg-slate-50">
      <div className="max-w-6xl mx-auto w-full px-6 py-8 space-y-6">
        <header>
          <h2 className="text-lg font-semibold text-gray-900">Analytics</h2>
          <p className="mt-1 text-sm text-gray-500">
            Responses exclude spam. Page views and conversion rate are lifetime totals.
          </p>
        </header>

        <section className="grid grid-cols-4 gap-3">
          <MetricCard
            label="Page views"
            value={data?.view_count ?? 0}
            sub="Lifetime total"
          />
          <MetricCard
            label="Responses"
            value={data?.submission_count ?? 0}
            sub={`${submissionsLast7} in the last 7 days`}
            trend={submissionTrend}
            trendPositive={submissionTrendPositive}
            sparkline={
              <Sparkline
                data={data?.sparkline_submissions ?? []}
                stroke="#0d9488"
                fillId="formResponsesSpark"
              />
            }
          />
          <MetricCard
            label="Spam filtered"
            value={data?.spam_count ?? 0}
            sub={`${spamLast7} in the last 7 days`}
            trend={spamTrend}
            trendPositive={spamTrendPositive === true ? false : spamTrendPositive === false ? true : null}
            sparkline={
              <Sparkline
                data={data?.sparkline_spam ?? []}
                stroke="#d97706"
                fillId="formSpamSpark"
              />
            }
          />
          <MetricCard
            label="Conversion rate"
            value={`${data?.conversion_rate ?? 0}%`}
            sub="Responses ÷ page views (lifetime)"
          />
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4 border-b border-gray-100">
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Submissions over time</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {hasAnyResponses
                  ? `${periodTotal} response${periodTotal === 1 ? "" : "s"} in this period`
                  : "Daily responses, spam excluded"}
              </p>
            </div>
            <div className="flex gap-1 rounded-lg border border-gray-200 bg-slate-50 p-0.5 shrink-0">
              {CHART_RANGES.map(({ value, label }) => (
                <button
                  key={String(value)}
                  type="button"
                  onClick={() => setChartRange(value)}
                  className={cn(
                    "px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
                    chartRange === value
                      ? "bg-white text-gray-900 shadow-sm"
                      : "text-gray-500 hover:text-gray-700",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="p-5">
            {!hasAnyResponses ? (
              <div className="h-56 flex items-center justify-center text-sm text-gray-500 rounded-lg bg-slate-50/80 border border-dashed border-gray-200">
                No responses yet.
              </div>
            ) : periodTotal === 0 ? (
              <div className="h-56 flex items-center justify-center text-sm text-gray-500 rounded-lg bg-slate-50/80 border border-dashed border-gray-200">
                No responses in this period.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 4, right: 4, left: -12, bottom: 0 }}
                    barCategoryGap={chartData.length > 60 ? "4%" : "18%"}
                  >
                    <defs>
                      <linearGradient id="formSubmissionsBar" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_BAR_TOP} stopOpacity={1} />
                        <stop offset="100%" stopColor={CHART_BAR_BOTTOM} stopOpacity={1} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#64748b", fontSize: 10 }}
                      axisLine={{ stroke: "#e5e7eb" }}
                      tickLine={false}
                      interval="preserveStartEnd"
                      minTickGap={chartData.length > 20 ? 28 : 8}
                    />
                    <YAxis
                      allowDecimals={false}
                      width={32}
                      tick={{ fill: "#64748b", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      domain={[0, yMax]}
                    />
                    <Tooltip
                      cursor={{ fill: CHART_BAR_HOVER }}
                      formatter={(v: number) => [v, "Responses"]}
                      labelFormatter={(_l: string, payload: any[]) => {
                        const row = payload?.[0]?.payload;
                        const d = row?.rawDate;
                        if (typeof d === "string") {
                          try {
                            return format(parseISO(d), "EEEE, MMM d, yyyy");
                          } catch {
                            return d;
                          }
                        }
                        return _l;
                      }}
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #e2e8f0",
                        boxShadow: "0 10px 15px -3px rgb(0 0 0 / 0.08)",
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="count"
                      fill="url(#formSubmissionsBar)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={barSize}
                      name="Responses"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
