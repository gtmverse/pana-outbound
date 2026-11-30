/**
 * Resolve budget original vs workspace-base currency for consistent UI rollups.
 */

export type BudgetCurrencyView = {
  originalCurrency: string;
  baseCurrency: string;
  allocatedOriginal: number;
  allocatedBase: number;
  allocatedUnconverted: boolean;
  currenciesDiffer: boolean;
  spentBase: number;
  committedBase: number;
  remainingBase: number;
};

export function resolveBudgetCurrencyView(
  budget: {
    currency?: string | null;
    total_budget?: number | string | null;
    total_budget_base?: number | string | null;
    base_currency_at_save?: string | null;
    rollup_currency?: string | null;
    effective_budget_base?: number | string | null;
    budget_base_unconverted?: boolean;
    effective_total_spent?: number | string | null;
    effective_total_committed?: number | string | null;
    effective_remaining_budget?: number | string | null;
    total_spent?: number | string | null;
    total_committed?: number | string | null;
    remaining_budget?: number | string | null;
  },
  workspaceCurrency?: string | null,
): BudgetCurrencyView {
  const originalCurrency = (budget.currency || "USD").toUpperCase();
  const baseCurrency = (
    budget.rollup_currency ||
    budget.base_currency_at_save ||
    workspaceCurrency ||
    originalCurrency
  ).toUpperCase();
  const allocatedOriginal = Number(budget.total_budget) || 0;
  let allocatedBase = allocatedOriginal;
  let allocatedUnconverted = false;

  if (budget.effective_budget_base != null) {
    allocatedBase = Number(budget.effective_budget_base) || 0;
    allocatedUnconverted = Boolean(budget.budget_base_unconverted);
  } else if (budget.total_budget_base != null) {
    allocatedBase = Number(budget.total_budget_base) || 0;
  } else if (originalCurrency !== baseCurrency) {
    allocatedBase = 0;
    allocatedUnconverted = true;
  }

  const spentBase =
    budget.effective_total_spent != null
      ? Number(budget.effective_total_spent) || 0
      : Number(budget.total_spent) || 0;
  const committedBase =
    budget.effective_total_committed != null
      ? Number(budget.effective_total_committed) || 0
      : Number(budget.total_committed) || 0;
  const remainingBase =
    budget.effective_remaining_budget != null
      ? Number(budget.effective_remaining_budget) || 0
      : budget.remaining_budget != null
        ? Number(budget.remaining_budget)
        : Math.max(0, allocatedBase - spentBase);

  return {
    originalCurrency,
    baseCurrency,
    allocatedOriginal,
    allocatedBase,
    allocatedUnconverted,
    currenciesDiffer: originalCurrency !== baseCurrency,
    spentBase,
    committedBase,
    remainingBase,
  };
}
