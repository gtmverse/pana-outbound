// @ts-nocheck
import { memo } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";
import { Users, Zap } from "lucide-react";

function InsightsEngagementDonut({ data, loading }) {
  if (loading && !data) {
    return (
      <div className="min-h-[420px] rounded-2xl border border-gray-200/80 bg-white p-6 shadow-sm animate-pulse" />
    );
  }

  const engaged = Number(data?.engaged || 0);
  const unengaged = Number(data?.unengaged || 0);
  const total = Number(data?.total || engaged + unengaged);
  const engagementPct =
    total > 0 ? Math.round((engaged / total) * 100) : 0;

  const pieData = [
    { key: "engaged", name: "Engaged", value: engaged, color: "#6366f1" },
    {
      key: "unengaged",
      name: "Unengaged",
      value: unengaged,
      color: "#e5e7eb",
    },
  ].filter((r) => r.value >= 0);

  const empty = total === 0;

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200/80 dark:border-border bg-white dark:bg-card shadow-sm">
      <div className="flex flex-col gap-2 border-b border-gray-100 dark:border-border bg-gradient-to-r from-slate-50/90 to-white dark:from-card dark:to-card px-6 py-5">
        <h3 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-gray-900 dark:text-foreground">
          <Users className="w-4 h-4 text-primary" />
          Team engagement
        </h3>
        <p className="text-sm text-gray-500 dark:text-muted-foreground">
          Members with at least one captured lead or tracked card event.
        </p>
      </div>

      <div className="px-6 py-8">
        {empty ? (
          <div className="flex flex-col items-center justify-center text-center py-10">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
              <Zap className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-gray-900">
              No members to show yet
            </p>
            <p className="text-xs text-gray-500 mt-1 max-w-sm">
              Once you invite members and run events, engagement will appear
              here.
            </p>
          </div>
        ) : (
          <div className="relative">
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={70}
                    outerRadius={100}
                    startAngle={90}
                    endAngle={-270}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {pieData.map((r) => (
                      <Cell key={r.key} fill={r.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #e5e7eb",
                      fontSize: "12px",
                      boxShadow:
                        "0 10px 15px -3px rgb(0 0 0 / 0.08), 0 4px 6px -4px rgb(0 0 0 / 0.06)",
                    }}
                    formatter={(v, n) => [v, n]}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-bold tracking-tight text-gray-900">
                {engagementPct}%
              </span>
              <span className="text-xs text-gray-500 mt-1">
                engaged of {total} {total === 1 ? "member" : "members"}
              </span>
            </div>
          </div>
        )}

        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-gray-500">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: "#6366f1" }}
              />
              Engaged
            </div>
            <p className="mt-1 text-lg font-semibold text-gray-900">
              {engaged.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-gray-500">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: "#94a3b8" }}
              />
              Unengaged
            </div>
            <p className="mt-1 text-lg font-semibold text-gray-900">
              {unengaged.toLocaleString()}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default memo(InsightsEngagementDonut);
