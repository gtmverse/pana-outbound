// @ts-nocheck
import { useState, useEffect } from "react";
import useSWR from "swr";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import Link from "next/link";
import { workspacePath } from "@/lib/workspacePath";
import {
  DollarSign,
  TrendingUp,
  Target,
  PieChart as PieChartIcon,
  AlertCircle,
  CheckCircle2,
  Info,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import expenseService from "@/lib/expenseService";
import { formatMoney, formatMoneyCompact } from "@/lib/formatMoney";
import { getCurrencySymbol } from "@/lib/currencyDisplay";
import { useProviderConnected } from "@/lib/integrations";
import apiClient from "@/lib/apiClient";

interface ROIDashboardProps {
  workspaceId: string;
}

export function ROIDashboard({ workspaceId }: ROIDashboardProps) {
  const [data, setData] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>("all");
  const [workspaceRoi, setWorkspaceRoi] = useState<any>(null);
  const [eventRoi, setEventRoi] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const { connected: isHubSpotConnected } = useProviderConnected(
    workspaceId,
    "hubspot",
  );

  useEffect(() => {
    if (workspaceId) {
      fetchData();
    }
  }, [workspaceId]);

  useEffect(() => {
    if (workspaceId && selectedEventId && selectedEventId !== "all") {
      fetchEventRoi();
    } else {
      setEventRoi(null);
    }
  }, [workspaceId, selectedEventId]);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [budgetsRes, eventsRes, roiRes] = await Promise.all([
        expenseService.getBudgets(workspaceId),
        apiClient.get(`/v1/${workspaceId}/events/`),
        expenseService.getWorkspaceSummary(workspaceId),
      ]);
      setData(
        Array.isArray(budgetsRes) ? budgetsRes : budgetsRes?.results || [],
      );
      setEvents(eventsRes?.results || eventsRes || []);
      setWorkspaceRoi(roiRes);
    } catch (error) {
      console.error("Failed to fetch ROI data", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchEventRoi = async () => {
    if (selectedEventId === "all") return;
    try {
      const roi =
        selectedEventId === "none"
          ? await expenseService.getExpensesWithoutEventRoi(workspaceId)
          : await expenseService.getEventExpenseRoi(
              workspaceId,
              selectedEventId,
            );
      setEventRoi(roi);
    } catch (error) {
      console.error("Failed to fetch event ROI", error);
    }
  };

  const activeRoi = selectedEventId === "all" ? workspaceRoi : eventRoi;
  const baseCurrency =
    activeRoi?.base_currency ||
    workspaceRoi?.base_currency ||
    "USD";
  const fmt = (n: number) => formatMoney(n, baseCurrency);
  const fmtCompact = (n: number) => formatMoneyCompact(n, baseCurrency);
  const currencySym = getCurrencySymbol(baseCurrency);

  const chartData = data.map((budget) => ({
    name: budget.event_title?.substring(0, 12) || "Event",
    budget:
      budget.effective_budget_base != null
        ? Number(budget.effective_budget_base)
        : budget.total_budget_base != null
          ? Number(budget.total_budget_base)
          : Number(budget.total_budget),
    spent:
      budget.effective_total_spent != null
        ? Number(budget.effective_total_spent)
        : Number(budget.total_spent),
  }));

  const COLORS = ["#f97316", "#3b82f6", "#10b981", "#8b5cf6", "#f43f5e"];

  const totalBudget =
    activeRoi?.total_budget ?? activeRoi?.allocated_budget ?? 0;
  const totalSpent = activeRoi?.total_spent ?? activeRoi?.total_spend ?? 0;
  const remaining =
    (activeRoi?.remaining_budget ?? totalBudget - totalSpent) || 0;
  const utilization = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;
  const efficiencyLabel =
    utilization <= 70 ? "High" : utilization <= 90 ? "Medium" : "Low";

  const totalCommitted = activeRoi?.total_committed ?? 0;
  const hasPending = totalCommitted > 0;

  const revenue =
    activeRoi?.revenue ?? activeRoi?.total_revenue ?? 0;
  const profit =
    activeRoi?.profit ?? activeRoi?.total_profit ?? 0;
  const hasProfit = activeRoi?.has_profit ?? profit > 0;

  if (loading) return null;

  return (
    <div className="space-y-6">
      {/* HubSpot info banner when not connected */}
      {!isHubSpotConnected && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
          <Info className="w-5 h-5 text-amber-600 shrink-0" />
          <div>
            <p className="text-sm font-medium">
              Connect HubSpot to see revenue from converted leads
            </p>
            <p className="text-xs text-amber-700 mt-0.5">
              Reconnect HubSpot to enable revenue tracking from deals.
            </p>
            <Link
              href={workspacePath(workspaceId, "/settings/integrations")}
              className="text-sm font-medium text-amber-700 hover:text-amber-900 underline mt-1 inline-block"
            >
              Go to Integrations →
            </Link>
          </div>
        </div>
      )}

      {/* Event Selector */}
      <div className="flex items-center gap-4">
        <label className="text-sm font-medium text-gray-600">
          View ROI for:
        </label>
        <Select value={selectedEventId} onValueChange={setSelectedEventId}>
          <SelectTrigger className="w-[240px]">
            <SelectValue placeholder="Select event" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Events (Workspace)</SelectItem>
            <SelectItem value="none">General (No Event)</SelectItem>
            {events.map((ev) => (
              <SelectItem key={ev.id} value={ev.id}>
                {ev.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Summary Stats - Real data */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-6">
        <Card className="bg-gradient-to-br from-orange-50 to-white border-orange-100 shadow-sm">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-orange-100 rounded-lg">
                <Target className="w-6 h-6 text-primary" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-500">
                  Resource Efficiency
                </p>
                <h3 className="text-2xl font-bold text-gray-900">
                  {efficiencyLabel}
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  {utilization.toFixed(1)}% budget utilized
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-100 shadow-sm">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-blue-100 rounded-lg">
                <DollarSign className="w-6 h-6 text-blue-600" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-500">
                  Remaining Budget
                </p>
                <h3 className="text-2xl font-bold text-gray-900">
                  {fmtCompact(remaining)}
                </h3>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-green-50 to-white border-green-100 shadow-sm">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-green-100 rounded-lg">
                <TrendingUp className="w-6 h-6 text-green-600" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-500">Total Spent</p>
                <h3 className="text-2xl font-bold text-gray-900">
                  {fmtCompact(totalSpent)}
                </h3>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-emerald-50 to-white border-emerald-100 shadow-sm">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-emerald-100 rounded-lg">
                <DollarSign className="w-6 h-6 text-emerald-600" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-500">
                  Revenue (from converted leads)
                </p>
                <h3 className="text-2xl font-bold text-gray-900">
                  {fmtCompact(revenue)}
                </h3>
              </div>
            </div>
          </CardContent>
        </Card>

        {hasProfit && (
          <Card className="bg-gradient-to-br from-teal-50 to-white border-teal-100 shadow-sm">
            <CardContent className="p-6">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-teal-100 rounded-lg">
                  <CheckCircle2 className="w-6 h-6 text-teal-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">
                    Profit / Gained
                  </p>
                  <h3 className="text-2xl font-bold text-gray-900">
                    {fmtCompact(profit)}
                  </h3>
                  <p className="text-xs text-teal-600 mt-0.5">
                    Revenue exceeds spending
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Category breakdown when event selected */}
      {activeRoi?.by_category && activeRoi.by_category.length > 0 && (
        <Card className="bg-white border-gray-100 shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <PieChartIcon className="w-5 h-5 text-blue-500" />
              Spend by Category
              {activeRoi.event_name && (
                <span className="text-sm font-normal text-gray-500">
                  — {activeRoi.event_name}
                </span>
              )}
            </CardTitle>
            <CardDescription>
              Expense breakdown by category for this event
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-4">
              {activeRoi.by_category.map((cat) => (
                <div
                  key={cat.category_id || "uncategorized"}
                  className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-50 border border-gray-100 min-w-[180px]"
                >
                  <div
                    className="w-4 h-4 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color || "#9CA3AF" }}
                  />
                  <div>
                    <p className="text-xs font-medium text-gray-500">
                      {cat.category_name}
                    </p>
                    <p className="text-base font-bold text-gray-900">
                      {fmt(cat.amount)}
                      <span className="text-gray-400 font-normal text-sm ml-1">
                        ({cat.percentage?.toFixed(1)}%)
                      </span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Budget vs Actual Bar Chart */}
        <Card className="bg-white border-gray-100 shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-primary" />
              Budget vs. Actual Spent
            </CardTitle>
            <CardDescription>Comparison across active events</CardDescription>
          </CardHeader>
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="name"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) =>
                    v >= 1000
                      ? `${currencySym}${(v / 1000).toFixed(1)}k`
                      : `${currencySym}${v}`
                  }
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#fff",
                    borderRadius: "8px",
                    border: "1px solid #f3f4f6",
                  }}
                  formatter={(value: number) => [fmt(value)]}
                />
                <Legend />
                <Bar
                  dataKey="budget"
                  fill="#e5e7eb"
                  radius={[4, 4, 0, 0]}
                  name="Budget"
                />
                <Bar
                  dataKey="spent"
                  fill="#f97316"
                  radius={[4, 4, 0, 0]}
                  name="Actual Spent"
                />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Expense Distribution */}
        <Card className="bg-white border-gray-100 shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <PieChartIcon className="w-5 h-5 text-blue-500" />
              Event Budget Share
            </CardTitle>
            <CardDescription>
              Distribution of total financial allocation
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="budget"
                >
                  {chartData.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={COLORS[index % COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip formatter={(value: number) => [fmt(value), "Budget"]} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
