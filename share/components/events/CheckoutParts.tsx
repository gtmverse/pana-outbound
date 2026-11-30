"use client";

import { useState } from "react";
import { ChevronDown, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney, taxLabel, type Billing, type QuoteItem } from "@/lib/ticketCheckout";

export const checkoutInputClass =
  "h-11 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

/** Optional company invoice details, collapsed until the buyer asks for them. */
export function BillingFields({ value, onChange }: { value: Billing; onChange: (next: Billing) => void }) {
  const [open, setOpen] = useState(Boolean(value.company || value.tax_id || value.address));
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <FileText className="h-4 w-4 text-gray-500" /> Need a company receipt?
        </span>
        <ChevronDown className={cn("h-4 w-4 text-gray-500 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input
            placeholder="Company name"
            aria-label="Billing company"
            value={value.company}
            onChange={(e) => onChange({ ...value, company: e.target.value })}
            className={checkoutInputClass}
          />
          <input
            placeholder="Tax number (GSTIN, VAT…)"
            aria-label="Billing tax number"
            value={value.tax_id}
            onChange={(e) => onChange({ ...value, tax_id: e.target.value })}
            className={checkoutInputClass}
          />
          <textarea
            placeholder="Billing address"
            aria-label="Billing address"
            rows={2}
            value={value.address}
            onChange={(e) => onChange({ ...value, address: e.target.value })}
            className={cn(checkoutInputClass, "h-auto py-2 sm:col-span-2")}
          />
          <p className="text-xs text-gray-500 sm:col-span-2">These details are printed on your receipt.</p>
        </div>
      ) : null}
    </section>
  );
}

type Totals = {
  items: QuoteItem[];
  discount_cents: number;
  fee_cents: number;
  tax_cents: number;
  tax_name: string;
  tax_rate: number;
  tax_inclusive: boolean;
  total_cents: number;
};

/** Line items, discount, tax, fee and total — the same breakdown everywhere the buyer sees money. */
export function PriceLines({ totals, currency, totalLabel = "Total" }: { totals: Totals; currency: string; totalLabel?: string }) {
  return (
    <div className="space-y-1.5 text-sm">
      {totals.items.map((item) => (
        <div key={item.ticket_type_id || item.booth_package_id || item.name} className="flex justify-between gap-2">
          <span className="text-gray-700">
            {item.quantity} × {item.name}
          </span>
          <span className="tabular-nums text-gray-900">{formatMoney(item.unit_price_cents * item.quantity, currency)}</span>
        </div>
      ))}
      {totals.discount_cents ? (
        <div className="flex justify-between text-emerald-700">
          <span>Discount</span>
          <span className="tabular-nums">−{formatMoney(totals.discount_cents, currency)}</span>
        </div>
      ) : null}
      {totals.tax_cents && !totals.tax_inclusive ? (
        <div className="flex justify-between text-gray-600">
          <span>{taxLabel(totals)}</span>
          <span className="tabular-nums">{formatMoney(totals.tax_cents, currency)}</span>
        </div>
      ) : null}
      {totals.fee_cents ? (
        <div className="flex justify-between text-gray-600">
          <span>Booking fee</span>
          <span className="tabular-nums">{formatMoney(totals.fee_cents, currency)}</span>
        </div>
      ) : null}
      <div className="flex justify-between border-t border-gray-100 pt-2 text-base font-semibold text-gray-900">
        <span>{totalLabel}</span>
        <span className="tabular-nums">{totals.total_cents ? formatMoney(totals.total_cents, currency) : "Free"}</span>
      </div>
      {totals.tax_cents && totals.tax_inclusive ? (
        <p className="text-right text-xs text-gray-500">
          Includes {formatMoney(totals.tax_cents, currency)} {totals.tax_name || "tax"}
        </p>
      ) : null}
    </div>
  );
}
