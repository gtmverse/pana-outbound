// @ts-nocheck
import { useMemo } from "react";
import {
  HiOutlineCurrencyDollar,
  HiOutlineDocumentText,
  HiOutlineReceiptPercent,
  HiOutlineSquares2X2,
} from "react-icons/hi2";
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
} from "recharts";
import {
  EventMetricGrid,
  EventMetricTile,
} from "@/components/events/event-tab-ui";
import { formatMoney } from "@/lib/formatMoney";
import { cn } from "@/lib/utils";
import ExpenseOverviewNotesPreview from "@/components/expenses/expense-overview-notes-preview";

const EXPENSE_DETAIL_SECTION =
  "rounded-xl border border-[#e5e7eb] bg-white overflow-hidden";

const CHART_COLORS = ["#8061FF", "#00C350", "#3B82F6", "#F97316", "#14B8A6"];

function calcTaxTotal(amount: number, taxes: any[]) {
  return (taxes || []).reduce(
    (a: number, t: any) => a + (amount * (parseFloat(t.rate) || 0)) / 100,
    0,
  );
}

function OverviewChartCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className={EXPENSE_DETAIL_SECTION}>
      <div className="border-b border-[#e5e7eb] px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

export function ExpenseDetailOverview({
  expense,
  currency,
  workspaceId,
  canEdit = false,
}: {
  expense: any;
  currency: string;
  workspaceId?: string;
  canEdit?: boolean;
}) {
  const cur = expense.currency || currency;
  const amount = parseFloat(expense.amount) || 0;
  const taxTotal = calcTaxTotal(amount, expense.taxes);
  const totalInc = amount + taxTotal;
  const items = expense.items || [];
  const invoiceCount = Array.isArray(expense.invoices)
    ? expense.invoices.length
    : 0;
  const hasForeignCurrency =
    cur.toUpperCase() !== currency.toUpperCase();
  const effectiveBase =
    expense.effective_amount_base != null
      ? Number(expense.effective_amount_base)
      : null;
  const displayExchangeRate = useMemo(() => {
    if (!hasForeignCurrency || effectiveBase == null || amount <= 0) {
      return expense.exchange_rate != null
        ? Number(expense.exchange_rate)
        : null;
    }
    const stored = expense.exchange_rate != null ? Number(expense.exchange_rate) : null;
    const implied = effectiveBase / amount;
    if (
      stored != null &&
      stored > 0 &&
      Math.abs(stored - 1) > 0.0001
    ) {
      return stored;
    }
    return implied;
  }, [hasForeignCurrency, effectiveBase, amount, expense.exchange_rate]);

  const breakdownChartData = useMemo(() => {
    const rows = [{ name: "Subtotal", amount, fill: CHART_COLORS[0] }];
    if (taxTotal > 0) {
      rows.push({ name: "Tax", amount: taxTotal, fill: CHART_COLORS[1] });
    }
    return rows;
  }, [amount, taxTotal]);

  const itemChartData = useMemo(() => {
    if (!items.length) return [];
    return items.map((it: any, index: number) => ({
      name: (it.name || `Item ${index + 1}`).slice(0, 18),
      amount: parseFloat(it.amount) || 0,
      fill: CHART_COLORS[index % CHART_COLORS.length],
    }));
  }, [items]);

  const categoryChartData = useMemo(() => {
    if (items.length) {
      const byCat = new Map<string, { name: string; amount: number; fill: string }>();
      items.forEach((it: any, index: number) => {
        const key = it.category_name || "Uncategorized";
        const prev = byCat.get(key);
        const amt = parseFloat(it.amount) || 0;
        if (prev) prev.amount += amt;
        else {
          byCat.set(key, {
            name: key,
            amount: amt,
            fill: it.category_color || CHART_COLORS[index % CHART_COLORS.length],
          });
        }
      });
      return Array.from(byCat.values());
    }
    if (expense.category_name) {
      return [
        {
          name: expense.category_name,
          amount,
          fill: expense.category_color || CHART_COLORS[0],
        },
      ];
    }
    return [];
  }, [items, expense.category_name, expense.category_color, amount]);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <EventMetricGrid columns={4}>
        <EventMetricTile
          label="Subtotal"
          value={formatMoney(amount, cur)}
          icon={HiOutlineCurrencyDollar}
        />
        <EventMetricTile
          label="Tax"
          value={formatMoney(taxTotal, cur)}
          icon={HiOutlineReceiptPercent}
        />
        <EventMetricTile
          label="Total"
          value={formatMoney(totalInc, cur)}
          icon={HiOutlineCurrencyDollar}
        />
        <EventMetricTile
          label={items.length ? "Line items" : "Invoices"}
          value={items.length || invoiceCount}
          icon={items.length ? HiOutlineSquares2X2 : HiOutlineDocumentText}
        />
      </EventMetricGrid>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <OverviewChartCard title="Amount breakdown">
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={breakdownChartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={3}
                  dataKey="amount"
                  nameKey="name"
                >
                  {breakdownChartData.map((entry, index) => (
                    <Cell key={`breakdown-${index}`} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: number) => [formatMoney(value, cur), ""]}
                  contentStyle={{
                    backgroundColor: "#fff",
                    borderRadius: "8px",
                    border: "1px solid #e5e7eb",
                    fontSize: "12px",
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs text-gray-600">
            {breakdownChartData.map((row) => (
              <span key={row.name} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: row.fill }}
                />
                {row.name}: {formatMoney(row.amount, cur)}
              </span>
            ))}
          </div>
        </OverviewChartCard>

        <OverviewChartCard
          title={items.length ? "Line items" : "By category"}
        >
          <div className="h-[220px] w-full">
            {(items.length ? itemChartData : categoryChartData).length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={items.length ? itemChartData : categoryChartData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "#6B7280" }}
                    interval={0}
                    angle={items.length > 3 ? -20 : 0}
                    textAnchor={items.length > 3 ? "end" : "middle"}
                    height={items.length > 3 ? 48 : 24}
                  />
                  <YAxis
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "#6B7280" }}
                    tickFormatter={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v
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
                  <Bar dataKey="amount" radius={[4, 4, 0, 0]}>
                    {(items.length ? itemChartData : categoryChartData).map(
                      (entry: any, index: number) => (
                        <Cell
                          key={`bar-${index}`}
                          fill={entry.fill || CHART_COLORS[index % CHART_COLORS.length]}
                        />
                      ),
                    )}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg bg-gray-50 text-sm text-gray-400">
                No category or item breakdown
              </div>
            )}
          </div>
        </OverviewChartCard>
      </div>

      {hasForeignCurrency && (
        <div className={cn(EXPENSE_DETAIL_SECTION, "p-4")}>
          <h3 className="mb-2 text-xs font-medium text-gray-500">
            Exchange rate
          </h3>
          {effectiveBase != null ? (
            <p className="text-sm text-gray-900">
              ≈{" "}
              {formatMoney(effectiveBase, currency)}
              {displayExchangeRate != null && (
                <span className="ml-2 text-xs text-gray-500">
                  @ {displayExchangeRate.toFixed(4)}
                  {expense.manual_exchange_rate ? " (manual)" : ""}
                </span>
              )}
            </p>
          ) : (
            <p className="text-sm text-amber-600">Exchange rate needed</p>
          )}
        </div>
      )}

      {(expense.taxes || []).length > 0 && (
        <div className={EXPENSE_DETAIL_SECTION}>
          <div className="border-b border-[#e5e7eb] px-4 py-3">
            <h3 className="text-sm font-semibold text-gray-900">Taxes</h3>
          </div>
          <div className="space-y-2 p-4">
            {expense.taxes.map((t: any, i: number) => {
              const amt = (amount * (parseFloat(t.rate) || 0)) / 100;
              return (
                <div key={i} className="flex justify-between text-sm">
                  <span className="text-gray-600">
                    {t.name}{" "}
                    <span className="text-gray-400">({t.rate}%)</span>
                  </span>
                  <span className="font-medium text-gray-900">
                    {formatMoney(amt, cur)}
                  </span>
                </div>
              );
            })}
            <div className="mt-1 flex justify-between border-t border-[#e5e7eb] pt-2 text-sm font-semibold">
              <span className="text-gray-700">Total (inc. tax)</span>
              <span className="text-gray-900">{formatMoney(totalInc, cur)}</span>
            </div>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className={EXPENSE_DETAIL_SECTION}>
          <div className="flex items-center justify-between border-b border-[#e5e7eb] px-4 py-3">
            <h3 className="text-sm font-semibold text-gray-900">
              Expense items
            </h3>
            <span className="text-xs text-gray-500">
              {items.length} item{items.length !== 1 ? "s" : ""}
            </span>
          </div>
          <div className="divide-y divide-[#e5e7eb]">
            {items.map((it: any, i: number) => {
              const itTax = calcTaxTotal(parseFloat(it.amount) || 0, it.taxes);
              return (
                <div key={i} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900">
                        {it.name || "—"}
                      </p>
                      {it.description && (
                        <p className="mt-0.5 text-xs text-gray-500">
                          {it.description}
                        </p>
                      )}
                      {it.category_name && (
                        <div className="mt-1 flex items-center gap-1">
                          {it.category_color && (
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: it.category_color }}
                            />
                          )}
                          <span className="text-xs text-gray-500">
                            {it.category_name}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-medium text-gray-900">
                        {formatMoney(parseFloat(it.amount || 0), cur)}
                      </p>
                      {itTax > 0 && (
                        <p className="mt-0.5 text-xs text-gray-500">
                          +tax {formatMoney(itTax, cur)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between border-t border-[#e5e7eb] bg-gray-50/50 px-4 py-3">
            <span className="text-xs font-medium text-gray-500">Total</span>
            <span className="text-sm font-semibold text-gray-900">
              {formatMoney(
                items.reduce(
                  (a: number, it: any) => a + (parseFloat(it.amount) || 0),
                  0,
                ),
                cur,
              )}
            </span>
          </div>
        </div>
      )}

      {workspaceId && expense?.id ? (
        <ExpenseOverviewNotesPreview
          workspaceId={workspaceId}
          expenseId={expense.id}
          canEdit={canEdit}
        />
      ) : null}
    </div>
  );
}
