/**
 * Format a numeric amount using the workspace ISO 4217 currency code (e.g. USD, EUR, INR).
 * @deprecated Prefer formatMoney from ./formatMoney for new code.
 */
import { formatMoneyCompact } from "./formatMoney";

export function formatWorkspaceCurrency(amount, currencyCode = "USD") {
  return formatMoneyCompact(amount, currencyCode);
}
