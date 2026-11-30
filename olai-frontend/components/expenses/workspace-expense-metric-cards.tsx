// @ts-nocheck
import {
  EventMetricGrid,
  EventMetricTile,
} from "@/components/events/event-tab-ui";
import {
  HiOutlineCalendarDays,
  HiOutlineClock,
  HiOutlineCurrencyDollar,
  HiOutlineUserGroup,
} from "react-icons/hi2";
import { formatMoney, formatMoneyCompact } from "@/lib/formatMoney";

export type WorkspaceExpenseMetricCardsProps = {
  total_budget: number;
  total_spent: number;
  total_committed: number;
  currency?: string;
  loading?: boolean;
  has_unconverted?: boolean;
  unconverted_count?: number;
};

/**
 * Workspace-level budget / spend metrics — shared by Budgets and Expenses overview
 * so layout, colors, and footers stay aligned.
 */
export function WorkspaceExpenseMetricCards({
  total_budget,
  total_spent,
  total_committed,
  currency = "USD",
  loading = false,
  has_unconverted = false,
  unconverted_count = 0,
}: WorkspaceExpenseMetricCardsProps) {
  const utilization =
    total_budget > 0 ? (total_spent / total_budget) * 100 : 0;
  const remaining = total_budget - total_spent;

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-[120px] animate-pulse rounded-xl border border-gray-200 bg-gray-50"
          />
        ))}
      </div>
    );
  }

  const fmt = (n: number) => formatMoneyCompact(n, currency);

  return (
    <div className="space-y-2">
      <EventMetricGrid columns={4}>
        <EventMetricTile label="Total budget" value={fmt(total_budget)} icon={HiOutlineCurrencyDollar} />
        <div className="rounded-xl border border-gray-200/90 bg-white px-3.5 py-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-gray-500">Total spent</p>
            <HiOutlineCurrencyDollar className="h-3.5 w-3.5 shrink-0 text-gray-400" />
          </div>
          <p className="mt-1.5 text-lg font-semibold tabular-nums text-gray-900">
            {fmt(total_spent)}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-gray-100">
              <div
                className={`h-full rounded-full ${
                  utilization > 90 ? "bg-red-500" : "bg-gray-900"
                }`}
                style={{ width: `${Math.min(utilization, 100)}%` }}
              />
            </div>
            <span className="text-[10px] font-medium tabular-nums text-gray-500">
              {utilization.toFixed(0)}%
            </span>
          </div>
        </div>
        <EventMetricTile label="Committed" value={fmt(total_committed)} icon={HiOutlineClock} />
        <EventMetricTile label="Remaining" value={fmt(remaining)} icon={HiOutlineCurrencyDollar} />
      </EventMetricGrid>

      {has_unconverted ? (
        <p className="text-xs text-amber-700">
          {unconverted_count} expense(s) excluded — exchange rate needed
        </p>
      ) : null}
    </div>
  );
}

export type EventExpenseMetricCardsProps = {
  /** Event allocated budget */
  allocated_budget: number;
  /** Sum of recorded expense amounts for this event */
  amount_used: number;
  /** Sum of expenses in pending approval */
  committed: number;
  currency?: string;
  expected_leads?: number;
  expected_demos?: number;
  loading?: boolean;
  has_unconverted?: boolean;
  unconverted_count?: number;
  allocated_budget_unconverted?: boolean;
  allocated_budget_original?: number;
  allocated_budget_currency?: string;
};

/**
 * Event-level metrics — same visual language as {@link WorkspaceExpenseMetricCards}
 * (pastel cards, header + icon, value, footer / progress bar).
 */
export function EventExpenseMetricCards({
  allocated_budget,
  amount_used,
  committed,
  currency = "USD",
  expected_leads = 0,
  expected_demos = 0,
  loading = false,
  has_unconverted = false,
  unconverted_count = 0,
  allocated_budget_unconverted = false,
  allocated_budget_original,
  allocated_budget_currency,
}: EventExpenseMetricCardsProps) {
  const utilization =
    allocated_budget > 0 ? (amount_used / allocated_budget) * 100 : 0;
  const remaining = allocated_budget - amount_used;
  const cpl = expected_leads > 0 ? amount_used / expected_leads : 0;
  const cpd = expected_demos > 0 ? amount_used / expected_demos : 0;
  const fmt = (n: number, maxFrac = 0) =>
    maxFrac > 0
      ? formatMoney(n, currency)
      : formatMoneyCompact(n, currency);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[128px] animate-pulse rounded-xl border border-gray-200 bg-gray-50"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:max-w-3xl">
          <div className="h-[128px] animate-pulse rounded-xl border border-gray-200 bg-gray-50" />
          <div className="h-[128px] animate-pulse rounded-xl border border-gray-200 bg-gray-50" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <EventMetricGrid columns={4}>
        <EventMetricTile
          label="Allocated budget"
          value={fmt(allocated_budget)}
          icon={HiOutlineCurrencyDollar}
        />
        <div className="rounded-xl border border-gray-200/90 bg-white px-3.5 py-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-gray-500">Amount used</p>
            <HiOutlineCurrencyDollar className="h-3.5 w-3.5 shrink-0 text-gray-400" />
          </div>
          <p className="mt-1.5 text-lg font-semibold tabular-nums text-gray-900">
            {fmt(amount_used)}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-gray-100">
              <div
                className={`h-full rounded-full ${
                  utilization > 90 ? "bg-red-500" : "bg-gray-900"
                }`}
                style={{ width: `${Math.min(utilization, 100)}%` }}
              />
            </div>
            <span className="text-[10px] font-medium tabular-nums text-gray-500">
              {utilization.toFixed(0)}%
            </span>
          </div>
        </div>
        <EventMetricTile
          label="Committed"
          value={fmt(committed)}
          icon={HiOutlineClock}
        />
        <EventMetricTile
          label="Remaining"
          value={fmt(Math.max(0, remaining))}
          icon={HiOutlineCurrencyDollar}
        />
      </EventMetricGrid>

      {allocated_budget_unconverted ? (
        <p className="text-xs text-amber-700">
          Allocated budget could not be converted to {currency}
          {allocated_budget_original != null && allocated_budget_currency
            ? ` — stored as ${formatMoneyCompact(
                allocated_budget_original,
                allocated_budget_currency,
              )}`
            : ""}
        </p>
      ) : null}

      {has_unconverted ? (
        <p className="text-xs text-amber-700">
          {unconverted_count} expense(s) excluded — exchange rate needed
        </p>
      ) : null}

      <EventMetricGrid columns={2}>
        <EventMetricTile
          label="Cost per lead"
          value={expected_leads > 0 ? fmt(cpl, 2) : "—"}
          icon={HiOutlineUserGroup}
        />
        <EventMetricTile
          label="Cost per demo"
          value={expected_demos > 0 ? fmt(cpd, 2) : "—"}
          icon={HiOutlineCalendarDays}
        />
      </EventMetricGrid>
    </div>
  );
}
