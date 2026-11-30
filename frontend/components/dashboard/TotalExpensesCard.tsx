// @ts-nocheck
import { useMemo, memo } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";
import { formatWorkspaceCurrency } from "@/lib/formatWorkspaceCurrency";
import { dashboardExpensesReportHref } from "./dashboardDrillLinks";
import { useWorkspaceId } from "@/lib/useWorkspaceId";

const PALETTE = [
  "#8061ff",
  "#ffe135",
  "#3f96ff",
  "#00c350",
  "#ff5400",
  "#9e13e6",
  "#f6773b",
  "#14b8a6",
];

function TotalExpensesCard({ data, loading, currency = "USD", filters }) {
  const ws = useWorkspaceId();
  const expensesReportHref =
    ws && filters ? dashboardExpensesReportHref(ws, filters) : undefined;
  const expenseBreakdown = data?.expenseBreakdown;

  const pieData = useMemo(() => {
    const rows = Array.isArray(expenseBreakdown) ? expenseBreakdown : [];
    return rows.map((row) => ({
      name: row.name,
      amount: row.amount,
    }));
  }, [expenseBreakdown]);

  if (loading || !data) {
    return (
      <div className="flex min-h-[400px] w-full min-w-0 animate-pulse flex-col items-start gap-6 rounded-2xl border border-gray-200/80 bg-gray-50 p-5 shadow-sm" />
    );
  }

  const breakdown = Array.isArray(data.expenseBreakdown)
    ? data.expenseBreakdown
    : [];
  const total = Math.max(0, data.totalExpensesAmount || 0);
  const hasExpenseData = breakdown.length > 0 && total > 0;

  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-6 rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm">
      <h3 className="text-base font-semibold tracking-tight text-gray-900">
        Total expenses
      </h3>

      <div className="w-full flex items-center justify-center relative h-[250px]">
        {breakdown.length === 0 ? (
          <p className="text-sm text-[#6b7280] py-16 text-center px-4">
            No expenses recorded for this month with the current filters.
          </p>
        ) : (
          <>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie
                  data={pieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={68}
                  outerRadius={100}
                  paddingAngle={2}
                  dataKey="amount"
                  nameKey="name"
                  stroke="#fff"
                  strokeWidth={2}
                >
                  {pieData.map((entry, i) => (
                    <Cell
                      key={`${entry.name}-${i}`}
                      fill={PALETTE[i % PALETTE.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) =>
                    formatWorkspaceCurrency(value, currency)
                  }
                  contentStyle={{
                    borderRadius: "8px",
                    border: "1px solid #e5e7eb",
                    fontSize: "12px",
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 pointer-events-none">
              <p className="text-sm text-[#4a4a4a]">Month total</p>
              <p className="text-xl font-semibold text-[#1a1a1a] text-center px-2">
                {formatWorkspaceCurrency(total, currency)}
              </p>
            </div>
          </>
        )}
      </div>

      {hasExpenseData ? (
        <div className="flex flex-col gap-4 w-full">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-semibold text-[#1a1a1a]">
              Expense breakdown
            </h4>
            {expensesReportHref ? (
              <Link
                href={expensesReportHref}
                className="text-sm font-medium text-[#4f46e5] hover:underline"
              >
                Expenses report →
              </Link>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 w-full max-h-[220px] overflow-y-auto">
            {breakdown.map((expense, index) => {
              const pct =
                total > 0
                  ? `${Math.round((expense.amount / total) * 100)}%`
                  : "0%";
              const color = PALETTE[index % PALETTE.length];
              return (
                <div
                  key={expense.name}
                  className="flex gap-4 items-center px-3 py-2 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  <div
                    className="flex items-center justify-center p-1 rounded-full w-10 h-10 shrink-0"
                    style={{ backgroundColor: `${color}33` }}
                  >
                    <div
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                  </div>

                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <p className="text-sm font-medium text-[#1a1a1a] truncate">
                      {expense.name}
                    </p>
                    <p className="text-sm text-[#4a4a4a]">{pct} of month</p>
                  </div>

                  <div className="flex flex-col gap-2 items-end shrink-0">
                    <p className="text-base font-semibold text-[#1a1a1a]">
                      {formatWorkspaceCurrency(expense.amount, currency)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default memo(TotalExpensesCard);
