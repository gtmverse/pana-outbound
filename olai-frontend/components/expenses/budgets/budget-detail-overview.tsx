// @ts-nocheck
import { useMemo, useState, useEffect } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import { EventExpenseMetricCards } from "@/components/expenses/workspace-expense-metric-cards";
import { formatMoney } from "@/lib/formatMoney";
import { resolveBudgetCurrencyView } from "@/lib/budgetCurrencyDisplay";
import { workspacePath } from "@/lib/workspacePath";
import { BUDGET_DETAIL_SECTION } from "@/lib/budget-detail-ui";
import { getBudgetHealth } from "@/lib/budget-health";
import { cn } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";
import BudgetOverviewNotesPreview from "@/components/expenses/budgets/budget-overview-notes-preview";

const CHART_COLORS = ["#8061FF", "#00C350", "#3B82F6", "#F97316", "#14B8A6"];
const REMAINING_SLICE_COLOR = "#CBD5E1";
const ALLOCATED_BAR_COLOR = "#8061FF";
const SPENT_BAR_COLOR = "#00C350";
const OVER_SPENT_BAR_COLOR = "#DC2626";

function useChartReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);
  return ready;
}

export default function BudgetDetailOverview({
  budget,
  workspaceId,
  workspaceCurrency,
  canEdit = false,
}: {
  budget: any;
  workspaceId: string;
  workspaceCurrency?: string;
  canEdit?: boolean;
}) {
  const currencyView = resolveBudgetCurrencyView(budget, workspaceCurrency);
  const cur = currencyView.originalCurrency;
  const rollupCurrency = currencyView.baseCurrency;
  const total = currencyView.allocatedOriginal;
  const rollupTotal = currencyView.allocatedBase;
  const spent = currencyView.spentBase;
  const committed = currencyView.committedBase;
  const utilization = Number(budget.budget_utilization) || 0;
  const health = getBudgetHealth(utilization);
  const budgetUnconverted = currencyView.allocatedUnconverted;
  const chartReady = useChartReady();
  const currenciesDiffer =
    (cur || "").toUpperCase() !== (rollupCurrency || "").toUpperCase();

  const categoryVariance = Array.isArray(budget.category_variance)
    ? budget.category_variance
    : [];

  const allocationChartData = useMemo(() => {
    if (categoryVariance.length) {
      return categoryVariance
        .filter((row) => Number(row.allocated) > 0)
        .map((row, index) => ({
          name: row.category_name || "Category",
          value: Number(row.allocated) || 0,
          color: row.color || CHART_COLORS[index % CHART_COLORS.length],
        }));
    }
    const allocs = budget.category_allocations || {};
    return Object.entries(allocs)
      .filter(([, amount]) => Number(amount) > 0)
      .map(([name, amount], index) => ({
        name,
        value: Number(amount) || 0,
        color: CHART_COLORS[index % CHART_COLORS.length],
      }));
  }, [budget.category_allocations, budget.category_variance]);

  const allocationYMax = useMemo(() => {
    if (!allocationChartData.length) return 0;
    return Math.max(...allocationChartData.map((row) => row.value));
  }, [allocationChartData]);

  const categoryCompareChartData = useMemo(
    () =>
      categoryVariance
        .filter(
          (row) => Number(row.allocated) > 0 || Number(row.spent) > 0,
        )
        .map((row) => {
          const allocated = Number(row.allocated) || 0;
          const spentAmt = Number(row.spent) || 0;
          const over =
            row.status === "over" ||
            Number(row.remaining) < 0 ||
            spentAmt > allocated;
          return {
            name: row.category_name || "Category",
            allocated,
            spent: spentAmt,
            over,
            spentColor: over ? OVER_SPENT_BAR_COLOR : SPENT_BAR_COLOR,
          };
        }),
    [categoryVariance],
  );

  const categoryCompareHasOverspend = useMemo(
    () => categoryCompareChartData.some((row) => row.over),
    [categoryCompareChartData],
  );

  const categoryCompareYMax = useMemo(() => {
    if (!categoryCompareChartData.length) return 0;
    return Math.max(
      ...categoryCompareChartData.flatMap((row) => [
        row.allocated,
        row.spent,
      ]),
    );
  }, [categoryCompareChartData]);

  const spendBreakdownData = useMemo(
    () =>
      [
        { name: "Spent", value: spent, color: "#8061FF" },
        { name: "Committed", value: committed, color: "#F97316" },
        {
          name: "Remaining",
          value: Math.max(0, rollupTotal - spent - committed),
          color: REMAINING_SLICE_COLOR,
        },
      ].filter((r) => r.value > 0),
    [spent, committed, rollupTotal],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <EventExpenseMetricCards
        allocated_budget={rollupTotal}
        amount_used={spent}
        committed={committed}
        currency={rollupCurrency}
        loading={false}
        has_unconverted={Boolean(budget.has_unconverted)}
        allocated_budget_unconverted={budgetUnconverted}
        allocated_budget_original={budgetUnconverted ? total : undefined}
        allocated_budget_currency={budgetUnconverted ? cur : undefined}
      />

      {budgetUnconverted ? (
        <p className="text-xs text-amber-700">
          Allocated budget could not be converted to {rollupCurrency} — stored
          as {formatMoney(total, cur)}
        </p>
      ) : null}

      {budget.has_unconverted ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Some expenses need an exchange rate and are excluded from totals.
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={BUDGET_DETAIL_SECTION}>
          <div className="border-b border-[#e5e7eb] px-4 py-3">
            <h3 className="text-sm font-semibold text-gray-900">
              Budget utilization
            </h3>
          </div>
          <div className="p-4">
            <div className="h-[220px] w-full min-w-0">
              {!chartReady ? (
                <div className="h-full w-full animate-pulse rounded-lg bg-gray-50" />
              ) : spendBreakdownData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={1}>
                  <PieChart>
                    <Pie
                      data={spendBreakdownData}
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={2}
                      dataKey="value"
                      nameKey="name"
                      stroke="#fff"
                      strokeWidth={2}
                      minAngle={4}
                      isAnimationActive={false}
                    >
                      {spendBreakdownData.map((entry, index) => (
                        <Cell key={`spend-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: number) => [
                        formatMoney(value, rollupCurrency),
                      ]}
                      contentStyle={{
                        backgroundColor: "#fff",
                        borderRadius: "8px",
                        border: "1px solid #e5e7eb",
                        fontSize: "12px",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-lg bg-gray-50 text-sm text-gray-400">
                  No spend recorded yet
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-4 text-xs text-gray-600">
              {spendBreakdownData.map((row) => (
                <span key={row.name} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                  {row.name}: {formatMoney(row.value, rollupCurrency)}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className={BUDGET_DETAIL_SECTION}>
          <div className="border-b border-[#e5e7eb] px-4 py-3">
            <h3 className="text-sm font-semibold text-gray-900">
              Category allocations
            </h3>
          </div>
          <div className="p-4">
            <div className="h-[220px] w-full min-w-0">
              {!chartReady ? (
                <div className="h-full w-full animate-pulse rounded-lg bg-gray-50" />
              ) : allocationChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={1}>
                  <BarChart
                    data={allocationChartData}
                    margin={{ top: 8, right: 8, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="name"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#6B7280" }}
                      interval={0}
                      angle={allocationChartData.length > 3 ? -20 : 0}
                      textAnchor={
                        allocationChartData.length > 3 ? "end" : "middle"
                      }
                      height={allocationChartData.length > 3 ? 48 : 24}
                    />
                    <YAxis
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#6B7280" }}
                      domain={[0, Math.max(allocationYMax * 1.15, 1)]}
                      allowDecimals={false}
                      tickFormatter={(v) =>
                        v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
                      }
                    />
                    <Tooltip
                      formatter={(value: number) => [formatMoney(value, cur)]}
                      contentStyle={{
                        backgroundColor: "#fff",
                        borderRadius: "8px",
                        border: "1px solid #e5e7eb",
                        fontSize: "12px",
                      }}
                    />
                    <Bar
                      dataKey="value"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                      maxBarSize={48}
                    >
                      {allocationChartData.map((entry, index) => (
                        <Cell key={`alloc-${index}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-lg bg-gray-50 text-sm text-gray-400">
                  No category allocations set
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {categoryCompareChartData.length > 0 ? (
        <div className={BUDGET_DETAIL_SECTION}>
          <div className="border-b border-[#e5e7eb] px-4 py-3">
            <h3 className="text-sm font-semibold text-gray-900">
              Allocated vs spent by category
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Category budget compared with approved expenses
              {currenciesDiffer
                ? ` · Allocated in ${cur}, spent in ${rollupCurrency}`
                : null}
            </p>
          </div>
          <div className="p-4">
            <div className="h-[280px] w-full min-w-0">
              {!chartReady ? (
                <div className="h-full w-full animate-pulse rounded-lg bg-gray-50" />
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={1}>
                  <BarChart
                    data={categoryCompareChartData}
                    margin={{ top: 8, right: 8, left: 4, bottom: 4 }}
                    barGap={8}
                    barCategoryGap="28%"
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="name"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#6B7280" }}
                      interval={0}
                      angle={categoryCompareChartData.length > 4 ? -20 : 0}
                      textAnchor={
                        categoryCompareChartData.length > 4 ? "end" : "middle"
                      }
                      height={categoryCompareChartData.length > 4 ? 52 : 28}
                    />
                    <YAxis
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#6B7280" }}
                      domain={[0, Math.max(categoryCompareYMax * 1.15, 1)]}
                      allowDecimals={false}
                      tickFormatter={(v) =>
                        v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
                      }
                    />
                    <Tooltip
                      formatter={(value: number, name: string, item: any) => {
                        const over = Boolean(item?.payload?.over);
                        if (name === "spent") {
                          return [
                            formatMoney(value, rollupCurrency),
                            over ? "Spent (over allocation)" : "Spent",
                          ];
                        }
                        return [formatMoney(value, cur), "Allocated"];
                      }}
                      contentStyle={{
                        backgroundColor: "#fff",
                        borderRadius: "8px",
                        border: "1px solid #e5e7eb",
                        fontSize: "12px",
                      }}
                    />
                    <Legend
                      verticalAlign="top"
                      height={28}
                      content={() => (
                        <div className="mb-1 flex flex-wrap items-center justify-center gap-4 text-xs text-gray-600">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: ALLOCATED_BAR_COLOR }}
                            />
                            Allocated
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: SPENT_BAR_COLOR }}
                            />
                            Spent
                          </span>
                          {categoryCompareHasOverspend ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: OVER_SPENT_BAR_COLOR,
                                }}
                              />
                              Over Spend
                            </span>
                          ) : null}
                        </div>
                      )}
                    />
                    <Bar
                      dataKey="allocated"
                      name="allocated"
                      fill={ALLOCATED_BAR_COLOR}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="spent"
                      name="spent"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {categoryCompareChartData.map((entry, index) => (
                        <Cell
                          key={`spent-${entry.name}-${index}`}
                          fill={entry.spentColor}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {categoryVariance.length > 0 ? (
        <div className={BUDGET_DETAIL_SECTION}>
          <div className="border-b border-[#e5e7eb] px-4 py-3">
            <h3 className="text-sm font-semibold text-gray-900">
              Category breakdown
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Allocated, spent, and remaining by category
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e5e7eb] text-left text-xs uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-2 font-medium">Category</th>
                  <th className="px-4 py-2 font-medium text-right">Allocated</th>
                  <th className="px-4 py-2 font-medium text-right">Spent</th>
                  <th className="px-4 py-2 font-medium text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e7eb]">
                {categoryVariance.map((row) => {
                  const remaining = Number(row.remaining) || 0;
                  const over = remaining < 0;
                  return (
                    <tr key={row.category_id || row.category_name}>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-2 text-gray-900">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: row.color || "#6B7280" }}
                          />
                          {row.category_name}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-gray-900">
                        {formatMoney(Number(row.allocated) || 0, cur)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-gray-900">
                        {formatMoney(Number(row.spent) || 0, rollupCurrency)}
                      </td>
                      <td
                        className={cn(
                          "px-4 py-2.5 text-right tabular-nums font-medium",
                          over ? "text-red-600" : "text-gray-900",
                        )}
                      >
                        {formatMoney(remaining, cur)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className={cn(BUDGET_DETAIL_SECTION, "p-4")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-gray-900">Health status</p>
            <p className="mt-0.5 text-xs text-gray-500">
              {utilization.toFixed(1)}% of budget used
            </p>
          </div>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
              health.color,
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", health.dot)} />
            {health.label}
          </span>
        </div>
        {budget.event ? (
          <p className="mt-3 text-sm text-gray-600">
            View{" "}
            <Link
              href={workspacePath(
                workspaceId,
                `/expenses?event=${budget.event}`,
              )}
              className="font-medium text-[#8061FF] hover:underline"
            >
              expenses for this event
            </Link>
          </p>
        ) : null}
      </div>

      {budget?.id ? (
        <BudgetOverviewNotesPreview
          workspaceId={workspaceId}
          budgetId={budget.id}
          canEdit={canEdit}
        />
      ) : null}
    </div>
  );
}
