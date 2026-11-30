import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Calendar,
  FileText,
  Receipt,
  Tag,
  User,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { getCurrencySymbol } from "@/lib/currencyDisplay";
import type { IndividualExpense } from "@/lib/individualExpenses";

function formatAmount(amount?: string, currency = "USD") {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "—";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "USD",
    }).format(n);
  } catch {
    return `${currency} ${amount}`;
  }
}

function formatDate(value?: string) {
  if (!value) return "—";
  const date = value.includes("T") ? new Date(value) : new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateTime(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatQty(value?: string) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return Number.isInteger(n) ? String(n) : String(n);
}

function SummaryRow({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[1rem_5.5rem_minmax(0,1fr)] items-start gap-x-2.5 py-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
      <span className="truncate pt-0.5 text-xs font-medium text-gray-500">{label}</span>
      <div className="min-w-0 text-sm text-gray-900">{children}</div>
    </div>
  );
}

export function IndividualExpenseQuickSummary({
  expense,
  open,
  onOpenChange,
  onEdit,
}: {
  expense: IndividualExpense | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (expense: IndividualExpense) => void;
}) {
  const currency = expense?.currency || "USD";
  const symbol = getCurrencySymbol(currency) || currency;
  const lines = expense?.line_items ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full max-h-[100dvh] w-full flex-col gap-0 overflow-hidden border-l border-gray-200 p-0 sm:max-w-lg"
      >
        <SheetHeader className="shrink-0 space-y-0 border-b border-gray-100 bg-gradient-to-br from-primary/5 via-white to-white px-5 pb-4 pt-5 pr-12 text-left">
          <SheetTitle className="truncate text-base font-semibold leading-tight text-gray-900">
            {expense?.title || "Expense"}
          </SheetTitle>
          <SheetDescription className="mt-1 text-lg font-semibold text-gray-900">
            {formatAmount(expense?.amount, currency)}
          </SheetDescription>
          {expense?.category ? (
            <span className="mt-2 inline-flex w-fit rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">
              {expense.category}
            </span>
          ) : null}
        </SheetHeader>

        {expense ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
            <div className="divide-y divide-gray-100">
              <SummaryRow icon={Calendar} label="Spent on">
                {formatDate(expense.spent_on)}
              </SummaryRow>
              <SummaryRow icon={Tag} label="Category">
                {expense.category || "—"}
              </SummaryRow>
              <SummaryRow icon={Receipt} label="Currency">
                {symbol} {currency}
              </SummaryRow>
              {expense.notes ? (
                <SummaryRow icon={FileText} label="Notes">
                  <span className="whitespace-pre-wrap">{expense.notes}</span>
                </SummaryRow>
              ) : null}
              <SummaryRow icon={User} label="Created by">
                {expense.created_by || "—"}
              </SummaryRow>
              <SummaryRow icon={Calendar} label="Created">
                {formatDateTime(expense.created_at)}
              </SummaryRow>
              <SummaryRow icon={Calendar} label="Updated">
                {formatDateTime(expense.updated_at)}
              </SummaryRow>
              {expense.bill_file_url ? (
                <SummaryRow icon={FileText} label="Bill">
                  <a
                    href={expense.bill_file_url}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all text-primary hover:underline"
                  >
                    {expense.bill_file_name || "View bill"}
                  </a>
                </SummaryRow>
              ) : null}
            </div>

            <div className="mt-4">
              <p className="text-xs font-medium text-gray-500">Line items</p>
              {lines.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500">No line items</p>
              ) : (
                <div className="mt-2 overflow-hidden rounded-lg border border-gray-200">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs font-medium text-gray-500">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Description</th>
                        <th className="px-3 py-2 text-right font-medium">Qty</th>
                        <th className="px-3 py-2 text-right font-medium">Unit price</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line, index) => (
                        <tr key={line.id || index} className="border-t border-gray-100">
                          <td className="px-3 py-2 text-gray-900">{line.description || "—"}</td>
                          <td className="px-3 py-2 text-right text-gray-700">{formatQty(line.quantity)}</td>
                          <td className="px-3 py-2 text-right text-gray-700">
                            {formatAmount(line.unit_price, currency)}
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-gray-900">
                            {formatAmount(line.amount, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : null}

        {expense ? (
          <div className="shrink-0 border-t border-gray-100 bg-gray-50/80 px-5 py-3.5">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onEdit(expense);
              }}
            >
              Edit
            </Button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
