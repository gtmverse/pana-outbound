"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { formatMoney, orderPagePath, publicGet, taxLabel } from "@/lib/ticketCheckout";

type Receipt = {
  number: string;
  invoice_number: string;
  kind: "tickets" | "booth";
  status: string;
  issued_at: string | null;
  currency: string;
  seller: { name: string; tax_id: string; address: string; email: string };
  buyer: { name: string; email: string; phone: string; company?: string; tax_id?: string; address?: string };
  event: { name: string; start_date: string | null; venue_name: string; city: string };
  lines: { description: string; quantity: number; unit_price_cents: number; amount_cents: number }[];
  subtotal_cents: number;
  discount_cents: number;
  promo_code: string;
  tax_cents: number;
  tax_name: string;
  tax_rate: number;
  tax_inclusive: boolean;
  fee_cents: number;
  total_cents: number;
  refunded_cents: number;
  payment_method: string;
};

function formatDate(value: string | null, withTime = false): string {
  if (!value) return "";
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "text-base font-semibold text-gray-900" : muted ? "text-gray-500" : "text-gray-700"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export default function ReceiptClient({ number, token }: { number: string; token: string }) {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    publicGet<Receipt>(`/public/orders/${encodeURIComponent(number)}/receipt/?token=${encodeURIComponent(token)}`)
      .then(setReceipt)
      .catch((err: Error) => setError(err.message));
  }, [number, token]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center">
          <h1 className="text-lg font-semibold text-gray-900">Receipt not available</h1>
          <p className="mt-1 text-sm text-gray-600">Check the link in your confirmation email.</p>
        </div>
      </div>
    );
  }
  if (!receipt) return <div className="min-h-screen bg-gray-50" />;

  const money = (cents: number) => formatMoney(cents, receipt.currency);
  const buyerLines = [receipt.buyer.company, receipt.buyer.name, receipt.buyer.address, receipt.buyer.email].filter(Boolean);

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-between print:hidden">
          <Link href={orderPagePath(receipt.number, token)} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
            <ArrowLeft className="h-4 w-4" /> Back to order
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <Printer className="h-4 w-4" /> Print or save as PDF
          </button>
        </div>

        <article className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm print:rounded-none print:border-0 print:shadow-none">
          <header className="flex flex-wrap items-start justify-between gap-6 border-b border-gray-100 pb-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">{receipt.tax_cents ? "Tax receipt" : "Receipt"}</p>
              <h1 className="mt-1 text-2xl font-bold text-gray-900">{receipt.invoice_number || receipt.number}</h1>
              <p className="mt-1 text-sm text-gray-500">
                Order {receipt.number}
                {receipt.issued_at ? ` · ${formatDate(receipt.issued_at, true)}` : ""}
              </p>
            </div>
            <div className="text-right text-sm text-gray-700">
              <p className="font-semibold text-gray-900">{receipt.seller.name}</p>
              {receipt.seller.address ? <p className="whitespace-pre-line">{receipt.seller.address}</p> : null}
              {receipt.seller.tax_id ? <p>Tax no. {receipt.seller.tax_id}</p> : null}
              {receipt.seller.email ? <p>{receipt.seller.email}</p> : null}
            </div>
          </header>

          <section className="grid gap-6 border-b border-gray-100 py-6 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Billed to</p>
              {buyerLines.map((line) => (
                <p key={line} className="whitespace-pre-line text-gray-900">
                  {line}
                </p>
              ))}
              {receipt.buyer.tax_id ? <p className="text-gray-700">Tax no. {receipt.buyer.tax_id}</p> : null}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Event</p>
              <p className="text-gray-900">{receipt.event.name}</p>
              <p className="text-gray-700">
                {[formatDate(receipt.event.start_date), receipt.event.venue_name, receipt.event.city].filter(Boolean).join(" · ")}
              </p>
            </div>
          </section>

          <table className="mt-6 w-full text-left text-sm">
            <thead className="border-b border-gray-200 text-xs text-gray-500">
              <tr>
                <th className="pb-2 font-medium">Description</th>
                <th className="pb-2 text-right font-medium">Qty</th>
                <th className="pb-2 text-right font-medium">Unit price</th>
                <th className="pb-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {receipt.lines.map((line) => (
                <tr key={line.description}>
                  <td className="py-2 text-gray-900">{line.description}</td>
                  <td className="py-2 text-right tabular-nums text-gray-700">{line.quantity}</td>
                  <td className="py-2 text-right tabular-nums text-gray-700">{money(line.unit_price_cents)}</td>
                  <td className="py-2 text-right tabular-nums text-gray-900">{money(line.amount_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ml-auto mt-4 max-w-xs space-y-1.5 text-sm">
            <Row label="Subtotal" value={money(receipt.subtotal_cents)} />
            {receipt.discount_cents ? (
              <Row label={`Discount${receipt.promo_code ? ` (${receipt.promo_code})` : ""}`} value={`−${money(receipt.discount_cents)}`} />
            ) : null}
            {receipt.tax_cents ? <Row label={taxLabel(receipt)} value={money(receipt.tax_cents)} muted={receipt.tax_inclusive} /> : null}
            {receipt.fee_cents ? <Row label="Booking fee" value={money(receipt.fee_cents)} /> : null}
            <div className="border-t border-gray-200 pt-2">
              <Row label="Total paid" value={money(receipt.total_cents)} strong />
            </div>
            {receipt.refunded_cents ? <Row label="Refunded" value={`−${money(receipt.refunded_cents)}`} /> : null}
            {receipt.refunded_cents ? <Row label="Net paid" value={money(receipt.total_cents - receipt.refunded_cents)} strong /> : null}
          </div>

          <footer className="mt-8 border-t border-gray-100 pt-4 text-xs text-gray-500">
            Paid by {receipt.payment_method}. {receipt.kind === "booth" ? "Exhibitor booth booking." : "Event tickets."}
            {receipt.fee_cents ? " The booking fee is charged by the ticketing platform." : ""}
          </footer>
        </article>
      </div>
    </div>
  );
}
