"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, CheckCircle2, Clock, ExternalLink, FileText, Store, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { PriceLines } from "@/components/events/CheckoutParts";
import {
  formatMoney,
  payWithRazorpay,
  publicGet,
  publicPost,
  type NextStep,
  type PublicOrder,
} from "@/lib/ticketCheckout";

const STATUS_COPY: Record<PublicOrder["status"], { title: string; tone: string }> = {
  paid: { title: "You're all set", tone: "border-emerald-200 bg-emerald-50 text-emerald-900" },
  pending: { title: "Waiting for payment", tone: "border-amber-200 bg-amber-50 text-amber-900" },
  failed: { title: "Payment failed", tone: "border-red-200 bg-red-50 text-red-900" },
  expired: { title: "This checkout expired", tone: "border-gray-200 bg-gray-50 text-gray-800" },
  cancelled: { title: "Order cancelled", tone: "border-gray-200 bg-gray-50 text-gray-800" },
  refunded: { title: "Order refunded", tone: "border-violet-200 bg-violet-50 text-violet-900" },
  partially_refunded: { title: "Partly refunded", tone: "border-violet-200 bg-violet-50 text-violet-900" },
};

export default function OrderPageClient({
  number,
  token,
  returnedFromPayment,
  cancelled,
}: {
  number: string;
  token: string;
  returnedFromPayment: boolean;
  cancelled: boolean;
}) {
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [next, setNext] = useState<NextStep>({ type: "none" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await publicGet<{ order: PublicOrder; next: NextStep }>(
        `/public/orders/${encodeURIComponent(number)}/?token=${encodeURIComponent(token)}`,
      );
      setOrder(res.order);
      setNext(res.next);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  }, [number, token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Coming back from Stripe the webhook can lag a few seconds; keep checking briefly.
  useEffect(() => {
    if (!returnedFromPayment || order?.status !== "pending") return;
    const t = setInterval(() => void load(), 2500);
    const stop = setTimeout(() => clearInterval(t), 30000);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
  }, [returnedFromPayment, order?.status, load]);

  const testPay = async (outcome: "paid" | "fail") => {
    setBusy(true);
    try {
      const res = await publicPost<{ order: PublicOrder }>(`/public/orders/${encodeURIComponent(number)}/test-pay/`, { token, outcome });
      setOrder(res.order);
      setNext({ type: "none" });
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const resume = async () => {
    if (next.type === "redirect") {
      window.location.href = next.url;
      return;
    }
    if (next.type === "razorpay") {
      setBusy(true);
      try {
        const paid = await payWithRazorpay(next, number, token);
        if (paid) setOrder(paid);
        await load();
      } catch (err: unknown) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }
  };

  if (error && !order) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center">
          <h1 className="text-lg font-semibold text-gray-900">Order not found</h1>
          <p className="mt-1 text-sm text-gray-600">Check the link in your confirmation email.</p>
        </div>
      </div>
    );
  }
  if (!order) return <div className="min-h-screen bg-gray-50" />;

  const copy = STATUS_COPY[order.status];
  const Icon = order.status === "paid" ? CheckCircle2 : order.status === "pending" ? Clock : XCircle;

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-xl space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">Order {order.number}</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">{order.event.name}</h1>
        </div>

        <div className={cn("flex items-start gap-3 rounded-2xl border p-4", copy.tone)}>
          <Icon className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="text-sm">
            <p className="font-semibold">{copy.title}</p>
            <p className="mt-0.5 opacity-90">
              {order.status === "paid"
                ? order.kind === "booth"
                  ? `Your booth is booked. We've emailed your exhibitor portal invitation to ${order.buyer_email}.`
                  : `We've emailed your tickets to ${order.buyer_email}.`
                : order.status === "pending"
                  ? cancelled
                    ? "Payment was cancelled. Your tickets are held until the checkout expires."
                    : returnedFromPayment
                      ? "Confirming your payment…"
                      : "Finish paying to get your tickets."
                  : order.status === "expired"
                    ? "Your hold on these tickets ran out. Start again from the event page."
                    : order.status === "failed"
                      ? "No money was taken. You can try again from the event page."
                      : "Contact the organiser if you have questions."}
            </p>
          </div>
        </div>

        {order.status === "pending" && order.provider === "mock" ? (
          <section className="space-y-3 rounded-2xl border border-sky-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-semibold text-gray-900">Test payment</p>
            <p className="text-xs text-gray-500">
              This workspace has no live payment keys, so no real card is charged. Choose what happens.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => testPay("paid")}
                className="h-11 flex-1 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                Pay {formatMoney(order.total_cents, order.currency)} (test)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => testPay("fail")}
                className="h-11 rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Simulate failure
              </button>
            </div>
          </section>
        ) : null}

        {order.status === "pending" && (next.type === "redirect" || next.type === "razorpay") && !returnedFromPayment ? (
          <button
            type="button"
            disabled={busy}
            onClick={resume}
            className="flex h-12 w-full items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Continue to payment
          </button>
        ) : null}

        {order.booth ? (
          <section className="flex items-start gap-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <Store className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="text-sm">
              <p className="font-semibold text-gray-900">{order.booth.company_name}</p>
              <p className="text-gray-600">{order.booth.package}</p>
            </div>
          </section>
        ) : null}

        <section className="space-y-2 rounded-2xl border border-gray-200 bg-white p-5 text-sm shadow-sm">
          <PriceLines totals={order} currency={order.currency} />
          {order.refunded_cents ? (
            <div className="flex justify-between text-violet-700">
              <span>Refunded</span>
              <span className="tabular-nums">{formatMoney(order.refunded_cents, order.currency)}</span>
            </div>
          ) : null}
          {order.receipt_url ? (
            <a
              href={order.receipt_url}
              className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-primary hover:underline"
            >
              <FileText className="h-3.5 w-3.5" /> View receipt{order.invoice_number ? ` ${order.invoice_number}` : ""}
            </a>
          ) : null}
        </section>

        {order.tickets.length ? (
          <section className="space-y-2 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-semibold text-gray-900">Tickets</p>
            <ul className="divide-y divide-gray-100">
              {order.tickets.map((t) => (
                <li key={`${t.email}-${t.portal_url}`} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900">{t.name}</p>
                    <p className="truncate text-xs text-gray-500">
                      {t.ticket_type} · {t.email}
                      {t.status === "cancelled" ? " · Cancelled" : ""}
                    </p>
                  </div>
                  {t.transferred ? (
                    <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                      <ArrowLeftRight className="h-3 w-3" /> Transferred
                    </span>
                  ) : t.status !== "cancelled" && t.portal_url ? (
                    <a
                      href={t.portal_url}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50"
                    >
                      Open ticket <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="text-xs text-gray-500">Forward each ticket link to the person it belongs to.</p>
          </section>
        ) : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </div>
    </div>
  );
}
