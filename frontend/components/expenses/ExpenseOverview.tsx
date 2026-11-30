// @ts-nocheck
import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarChart3, LineChart as LineChartIcon, Filter } from "lucide-react";
import {
  ResponsiveContainer,
  Tooltip,
  Legend,
  XAxis,
  YAxis,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Bar,
  BarChart,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import expenseService from "@/lib/expenseService";
import apiClient from "@/lib/apiClient";
import { WorkspaceExpenseMetricCards } from "@/components/expenses/workspace-expense-metric-cards";
import { CurrencyBreakdown } from "@/components/expenses/CurrencyBreakdown";
import { formatMoneyCompact } from "@/lib/formatMoney";
import { getCurrencySymbol } from "@/lib/currencyDisplay";

interface BudgetOverviewProps {
  workspaceId: string;
  /** Workspace default currency (e.g. from profile); used when no budget rows loaded yet. */
  workspaceCurrency?: string | null;
}

const PERIOD_OPTIONS = [
  { value: "all", label: "All time" },
  { value: "30d", label: "Last 30 days" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "3m", label: "Last 3 months" },
  { value: "ytd", label: "This year" },
] as const;

export function BudgetOverview({
  workspaceId,
  workspaceCurrency,
}: BudgetOverviewProps) {
  const [stats, setStats] = useState<any>({
    total_budget: 0,
    total_spent: 0,
    total_committed: 0,
    remaining_budget: 0,
  });
  const [budgets, setBudgets] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [categoryData, setCategoryData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Per-chart filters
  const [categoryEventFilter, setCategoryEventFilter] = useState<string>("all");
  const [categoryPeriodFilter, setCategoryPeriodFilter] =
    useState<string>("all");
  const [budgetEventFilter, setBudgetEventFilter] = useState<string>("all");
  const [budgetPeriodFilter, setBudgetPeriodFilter] = useState<string>("all");

  useEffect(() => {
    if (workspaceId) {
      fetchBaseData();
    }
  }, [workspaceId]);

  useEffect(() => {
    if (workspaceId) {
      fetchCategoryData();
    }
  }, [workspaceId, categoryEventFilter]);

  const fetchBaseData = async () => {
    try {
      setLoading(true);
      const [summaryData, budgetsData, eventsRes] = await Promise.all([
        expenseService.getWorkspaceSummary(workspaceId),
        expenseService.getBudgets(workspaceId),
        apiClient.get(`/v1/${workspaceId}/events/`),
      ]);
      setStats(summaryData);
      setBudgets(
        Array.isArray(budgetsData) ? budgetsData : budgetsData?.results || [],
      );
      setEvents(eventsRes?.results || eventsRes || []);
      // Initial category data for "all" events
      const catRes = await expenseService.getCategoryTotals(workspaceId, null);
      setCategoryData(catRes);
    } catch (error) {
      console.error("Failed to fetch budget summary", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchCategoryData = async () => {
    try {
      const eventId =
        categoryEventFilter === "all"
          ? null
          : categoryEventFilter === "none"
            ? "none"
            : categoryEventFilter;
      const res = await expenseService.getCategoryTotals(workspaceId, eventId);
      setCategoryData(res);
    } catch (error) {
      console.error("Failed to fetch category totals", error);
      setCategoryData(null);
    }
  };

  const categoryChartData = useMemo(() => {
    const cats = categoryData?.categories || [];
    return cats.map((c: any) => ({
      name: c.category_name,
      amount: c.amount,
      fill: c.color || "#9CA3AF",
    }));
  }, [categoryData]);

  const budgetChartData = useMemo(() => {
    let list = budgets;
    if (budgetEventFilter === "none") {
      list = budgets.filter((b: any) => !b.event);
    } else if (budgetEventFilter !== "all") {
      list = budgets.filter((b: any) => b.event === budgetEventFilter);
    }
    return list.map((b: any) => ({
      name: b.event_title?.substring(0, 16) || "Event",
      budget:
        b.effective_budget_base != null
          ? Number(b.effective_budget_base)
          : b.total_budget_base != null
            ? Number(b.total_budget_base)
            : Number(b.total_budget),
      actual:
        b.effective_total_spent != null
          ? Number(b.effective_total_spent)
          : Number(b.total_spent),
    }));
  }, [budgets, budgetEventFilter]);

  if (loading) {
    return (
      <div className="mb-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[120px] animate-pulse rounded-xl border border-[#e5e7eb] bg-gray-50"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-[280px] animate-pulse rounded-xl border border-[#e5e7eb] bg-gray-50"
            />
          ))}
        </div>
      </div>
    );
  }

  const baseCurrency =
    stats.base_currency || workspaceCurrency || budgets[0]?.currency || "USD";
  const fmt = (n: number) => formatMoneyCompact(n, baseCurrency);
  const currencySym = getCurrencySymbol(baseCurrency);

  return (
    <div className="mb-6 space-y-4">
      <WorkspaceExpenseMetricCards
        total_budget={Number(stats.total_budget) || 0}
        total_spent={Number(stats.total_spent) || 0}
        total_committed={Number(stats.total_committed) || 0}
        currency={baseCurrency}
        has_unconverted={Boolean(stats.has_unconverted)}
        unconverted_count={stats.unconverted_count ?? 0}
      />

      {stats.has_unconverted ? (
        <p className="text-xs text-amber-700">
          {stats.unconverted_message ||
            `${stats.unconverted_count ?? 0} expense(s) excluded — exchange rate needed`}
        </p>
      ) : null}

      <CurrencyBreakdown
        breakdown={stats.currency_breakdown ?? []}
        baseCurrency={baseCurrency}
        totalBase={Number(stats.total_spent) || 0}
        forceShow={Boolean(stats.mixed_currency_warning)}
      />

      {/* Charts row - side by side with per-chart filters */}
      <div className="flex w-full flex-col gap-4 lg:flex-row">
        {/* Spending by Category */}
        <Card className="min-w-0 flex-1 border-[#e5e7eb] bg-white shadow-none">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-2">
            <CardTitle className="text-sm font-medium text-gray-500 flex items-center gap-2 min-w-0">
              <BarChart3 className="w-4 h-4 text-blue-500 shrink-0" />
              Spending by Category
            </CardTitle>
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 text-xs text-gray-500">
                <Filter className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Filter:</span>
              </div>
              <Select
                value={categoryEventFilter}
                onValueChange={setCategoryEventFilter}
              >
                <SelectTrigger className="h-8 w-[100px] text-xs shrink-0">
                  <SelectValue placeholder="Event" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All events</SelectItem>
                  <SelectItem value="none">General (no event)</SelectItem>
                  {events.map((ev) => (
                    <SelectItem key={ev.id} value={ev.id}>
                      {ev.name?.substring(0, 20) || "Event"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={categoryPeriodFilter}
                onValueChange={setCategoryPeriodFilter}
              >
                <SelectTrigger className="h-8 w-[100px] text-xs shrink-0">
                  <SelectValue placeholder="Period" />
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-[220px] w-full">
              {categoryChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryChartData}
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={3}
                      dataKey="amount"
                      nameKey="name"
                    >
                      {categoryChartData.map((entry: any, index: number) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.fill || `hsl(${index * 47}, 70%, 55%)`}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: number) => [fmt(value), "Spent"]}
                      contentStyle={{
                        backgroundColor: "#fff",
                        borderRadius: "8px",
                        border: "1px solid #e5e7eb",
                      }}
                    />
                    <Legend
                      formatter={(value) => (
                        <span style={{ fontSize: "11px", color: "#6B7280" }}>
                          {value}
                        </span>
                      )}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-gray-400 bg-gray-50 rounded-lg">
                  No category data for this filter
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Budget vs Actual by Event */}
        <Card className="min-w-0 flex-1 border-[#e5e7eb] bg-white shadow-none">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-2">
            <CardTitle className="text-sm font-medium text-gray-500 flex items-center gap-2 min-w-0">
              <LineChartIcon className="w-4 h-4 text-primary shrink-0" />
              Budget vs Actual by Event
            </CardTitle>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs text-gray-500">
                <Filter className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Filter:</span>
              </div>
              <Select
                value={budgetEventFilter}
                onValueChange={setBudgetEventFilter}
              >
                <SelectTrigger className="h-8 w-[100px] text-xs shrink-0">
                  <SelectValue placeholder="Event" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All events</SelectItem>
                  <SelectItem value="none">General (no event)</SelectItem>
                  {events.map((ev) => (
                    <SelectItem key={ev.id} value={ev.id}>
                      {ev.name?.substring(0, 20) || "Event"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={budgetPeriodFilter}
                onValueChange={setBudgetPeriodFilter}
              >
                <SelectTrigger className="h-8 w-[100px] text-xs shrink-0">
                  <SelectValue placeholder="Period" />
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-[220px] w-full">
              {budgetChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={budgetChartData}
                    margin={{ top: 10, right: 20, left: 0, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="name"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#6B7280" }}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#6B7280" }}
                      tickFormatter={(v) =>
                        v >= 1000
                          ? `${currencySym}${(v / 1000).toFixed(1)}k`
                          : `${currencySym}${v}`
                      }
                      interval={0}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#fff",
                        borderRadius: "8px",
                        border: "1px solid #e5e7eb",
                      }}
                      formatter={(value: number) => [fmt(value)]}
                    />
                    <Legend />
                    <Bar
                      dataKey="budget"
                      fill="#6b7280"
                      radius={[4, 4, 0, 0]}
                      name="Budget"
                    />
                    <Bar
                      dataKey="actual"
                      fill="#8061FF"
                      radius={[4, 4, 0, 0]}
                      name="Actual spent"
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-gray-400 bg-gray-50 rounded-lg">
                  No budget data for this filter
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
