// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QrReportMetricTile, QrSparkline } from "@/components/qr/QrMetricTile";
import { fetchQrScans, type QRScanAnalytics } from "@/lib/qrCodesService";
import { cn } from "@/lib/utils";

const RANGE_OPTIONS = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
] as const;

const CHART_TABS = [
  { value: "timeline", label: "Timeline" },
  { value: "devices", label: "Devices" },
  { value: "locations", label: "Locations" },
] as const;

const PIE_COLORS = ["#6366f1", "#22c55e", "#f97316", "#a855f7", "#64748b", "#0ea5e9"];

type ScanAnalyticsPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  qrCodeId: string | null;
  qrLabel?: string;
};

function formatDayLabel(dateStr: string): string {
  if (!dateStr) return "";
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function mergeDaySeries(
  total: { date: string; count: number }[],
  unique: { date: string; count: number }[],
) {
  const uniqueMap = new Map(unique.map((u) => [String(u.date).slice(0, 10), u.count]));
  return total.map((d) => {
    const key = String(d.date).slice(0, 10);
    return {
      date: key,
      label: formatDayLabel(key),
      total: d.count,
      unique: uniqueMap.get(key) ?? 0,
    };
  });
}

export default function ScanAnalyticsPanel({
  open,
  onOpenChange,
  workspaceId,
  qrCodeId,
  qrLabel,
}: ScanAnalyticsPanelProps) {
  const [data, setData] = useState<QRScanAnalytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState(30);
  const [chartTab, setChartTab] = useState("timeline");
  const [scanFilter, setScanFilter] = useState<"all" | "unique" | "repeat">("all");

  useEffect(() => {
    if (!open || !qrCodeId) return;
    setLoading(true);
    fetchQrScans(workspaceId, qrCodeId, { days })
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [open, qrCodeId, workspaceId, days]);

  const byDay = useMemo(
    () =>
      (data?.byDay || []).map((d) => ({
        date: d.date ? String(d.date).slice(0, 10) : "",
        count: d.count,
      })),
    [data],
  );

  const byDayUnique = useMemo(
    () =>
      (data?.byDayUnique || []).map((d) => ({
        date: d.date ? String(d.date).slice(0, 10) : "",
        count: d.count,
      })),
    [data],
  );

  const timelineData = useMemo(
    () => mergeDaySeries(byDay, byDayUnique),
    [byDay, byDayUnique],
  );

  const sparklineTotal = useMemo(
    () => byDay.map((d) => ({ date: d.date, count: d.count })),
    [byDay],
  );
  const sparklineUnique = useMemo(
    () => byDayUnique.map((d) => ({ date: d.date, count: d.count })),
    [byDayUnique],
  );

  const byHour = useMemo(
    () =>
      (data?.byHour || []).map((h) => ({
        hour: h.hour ? new Date(h.hour).toLocaleTimeString([], { hour: "2-digit" }) : "",
        count: h.count,
      })),
    [data],
  );

  const byDevice = useMemo(
    () =>
      (data?.byDevice || []).map((d) => ({
        name: d.device_type || "Unknown",
        value: d.count,
      })),
    [data],
  );

  const byCountry = useMemo(
    () =>
      (data?.byCountry || [])
        .filter((c) => c.country)
        .map((c) => ({
          name: c.country || "Unknown",
          count: c.count,
        })),
    [data],
  );

  const repeatScans = data?.repeatScans ?? Math.max(0, (data?.totalScans ?? 0) - (data?.uniqueScans ?? 0));

  const filteredTimeline = timelineData.map((row) => {
    if (scanFilter === "unique") {
      return { ...row, total: row.unique, unique: row.unique };
    }
    if (scanFilter === "repeat") {
      return { ...row, total: Math.max(0, row.total - row.unique), unique: 0 };
    }
    return row;
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-gray-100 px-6 py-4">
          <DialogTitle className="text-base font-semibold">
            {qrLabel ? `${qrLabel} — Scan report` : "Scan report"}
          </DialogTitle>
        </DialogHeader>

        <div className="max-h-[calc(92vh-4.5rem)] overflow-y-auto px-6 py-5">
          {/* Filters */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-0.5" role="tablist" aria-label="Date range">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={days === opt.value}
                  onClick={() => setDays(opt.value)}
                  className={cn(
                    "rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    days === opt.value
                      ? "bg-gray-100 text-gray-900"
                      : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-0.5" role="tablist" aria-label="Scan type">
              {(
                [
                  { value: "all", label: "All scans" },
                  { value: "unique", label: "Unique only" },
                  { value: "repeat", label: "Repeat only" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={scanFilter === opt.value}
                  onClick={() => setScanFilter(opt.value)}
                  className={cn(
                    "rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    scanFilter === opt.value
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-gray-500">Loading report…</p>
          ) : data ? (
            <div className="space-y-6">
              {/* Metric cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <QrReportMetricTile
                  label="Total scans"
                  value={data.totalScans.toLocaleString()}
                  sub={`Last ${days} days`}
                  accent="#6366f1"
                  sparkline={
                    <QrSparkline
                      data={sparklineTotal}
                      stroke="#6366f1"
                      fillId="qrReportTotal"
                    />
                  }
                />
                <QrReportMetricTile
                  label="Unique scans"
                  value={data.uniqueScans.toLocaleString()}
                  sub={`${data.totalScans ? Math.round((data.uniqueScans / data.totalScans) * 100) : 0}% of total`}
                  accent="#22c55e"
                  sparkline={
                    <QrSparkline
                      data={sparklineUnique}
                      stroke="#22c55e"
                      fillId="qrReportUnique"
                    />
                  }
                />
                <QrReportMetricTile
                  label="Repeat scans"
                  value={repeatScans.toLocaleString()}
                  sub="Return visitors"
                  accent="#f97316"
                  sparkline={
                    <QrSparkline
                      data={sparklineTotal.map((d, i) => ({
                        date: d.date,
                        count: Math.max(0, d.count - (sparklineUnique[i]?.count ?? 0)),
                      }))}
                      stroke="#f97316"
                      fillId="qrReportRepeat"
                    />
                  }
                />
              </div>

              {/* Chart tabs */}
              <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-100 px-4 py-2">
                  {CHART_TABS.map((tab) => (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => setChartTab(tab.value)}
                      className={cn(
                        "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                        chartTab === tab.value
                          ? "bg-gray-100 text-gray-900"
                          : "text-gray-500 hover:bg-gray-50",
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="p-4">
                  {chartTab === "timeline" ? (
                    filteredTimeline.length > 0 ? (
                      <div className="space-y-6">
                        <div className="h-[240px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={filteredTimeline} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                              <defs>
                                <linearGradient id="qrTimelineTotal" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#6366f1" stopOpacity={0.25} />
                                  <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
                                </linearGradient>
                                <linearGradient id="qrTimelineUnique" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#22c55e" stopOpacity={0.2} />
                                  <stop offset="100%" stopColor="#22c55e" stopOpacity={0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                              <XAxis
                                dataKey="label"
                                tick={{ fontSize: 11, fill: "#6b7280" }}
                                tickLine={false}
                                axisLine={{ stroke: "#e5e7eb" }}
                              />
                              <YAxis
                                tick={{ fontSize: 11, fill: "#6b7280" }}
                                tickLine={false}
                                axisLine={false}
                                allowDecimals={false}
                              />
                              <Tooltip
                                contentStyle={{
                                  borderRadius: 8,
                                  border: "1px solid #e5e7eb",
                                  fontSize: 12,
                                }}
                              />
                              <Legend wrapperStyle={{ fontSize: 12 }} />
                              {scanFilter !== "repeat" ? (
                                <Area
                                  type="monotone"
                                  dataKey="total"
                                  name="Total"
                                  stroke="#6366f1"
                                  strokeWidth={2}
                                  fill="url(#qrTimelineTotal)"
                                />
                              ) : null}
                              {scanFilter !== "unique" && scanFilter !== "repeat" ? (
                                <Area
                                  type="monotone"
                                  dataKey="unique"
                                  name="Unique"
                                  stroke="#22c55e"
                                  strokeWidth={2}
                                  fill="url(#qrTimelineUnique)"
                                />
                              ) : null}
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>

                        {byHour.length > 0 ? (
                          <div>
                            <p className="mb-3 text-sm font-medium text-gray-900">Last 24 hours</p>
                            <div className="h-[160px] w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={byHour} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                                  <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                                  <XAxis dataKey="hour" tick={{ fontSize: 10, fill: "#6b7280" }} tickLine={false} />
                                  <YAxis tick={{ fontSize: 10, fill: "#6b7280" }} tickLine={false} axisLine={false} allowDecimals={false} />
                                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                                  <Bar dataKey="count" fill="#6366f1" radius={[4, 4, 0, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <p className="py-12 text-center text-sm text-gray-500">No scan activity in this period.</p>
                    )
                  ) : null}

                  {chartTab === "devices" ? (
                    byDevice.length > 0 ? (
                      <div className="grid gap-6 lg:grid-cols-2">
                        <div className="h-[220px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={byDevice}
                                dataKey="value"
                                nameKey="name"
                                innerRadius={50}
                                outerRadius={80}
                                paddingAngle={2}
                              >
                                {byDevice.map((_, i) => (
                                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                                ))}
                              </Pie>
                              <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                              <Legend wrapperStyle={{ fontSize: 12 }} />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                        <div className="space-y-2">
                          {byDevice.map((d, i) => (
                            <div key={d.name} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                              <span className="flex items-center gap-2 text-sm text-gray-700">
                                <span
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{ background: PIE_COLORS[i % PIE_COLORS.length] }}
                                />
                                {d.name}
                              </span>
                              <span className="text-sm font-semibold tabular-nums text-gray-900">{d.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="py-12 text-center text-sm text-gray-500">No device data yet.</p>
                    )
                  ) : null}

                  {chartTab === "locations" ? (
                    byCountry.length > 0 ? (
                      <div className="h-[260px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={byCountry}
                            layout="vertical"
                            margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" horizontal={false} />
                            <XAxis type="number" tick={{ fontSize: 11, fill: "#6b7280" }} allowDecimals={false} />
                            <YAxis
                              type="category"
                              dataKey="name"
                              tick={{ fontSize: 11, fill: "#6b7280" }}
                              width={80}
                            />
                            <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                            <Bar dataKey="count" fill="#6366f1" radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <p className="py-12 text-center text-sm text-gray-500">No location data yet.</p>
                    )
                  ) : null}
                </div>
              </div>

              {data.recentScans?.length > 0 ? (
                <div>
                  <p className="mb-3 text-sm font-semibold text-gray-900">Recent scans</p>
                  <div className="overflow-x-auto rounded-xl border border-gray-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        <tr>
                          <th className="px-4 py-2.5">Time</th>
                          <th className="px-4 py-2.5">Device</th>
                          <th className="px-4 py-2.5">Location</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentScans.map((s: any) => (
                          <tr key={s.id} className="border-t border-gray-100">
                            <td className="px-4 py-2.5 text-sm text-gray-900">
                              {s.scanned_at ? new Date(s.scanned_at).toLocaleString() : "—"}
                            </td>
                            <td className="px-4 py-2.5 text-sm text-gray-600">{s.device_type || "—"}</td>
                            <td className="px-4 py-2.5 text-sm text-gray-600">
                              {[s.city, s.country].filter(Boolean).join(", ") || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-gray-500">No analytics yet.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
