"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Calendar, Lock, MapPin, Minus, Plus, Tag } from "lucide-react";
import { cn } from "@/lib/utils";
import { BillingFields, PriceLines, checkoutInputClass } from "@/components/events/CheckoutParts";
import {
  CheckoutError,
  EMPTY_BILLING,
  billingBody,
  formatMoney,
  orderPagePath,
  payWithRazorpay,
  publicGet,
  publicPost,
  type NextStep,
  type PublicOrder,
  type Quote,
  type TicketsInfo,
} from "@/lib/ticketCheckout";

type Person = { first_name: string; last_name: string; email: string; company: string };
const EMPTY_PERSON: Person = { first_name: "", last_name: "", email: "", company: "" };

const inputClass = checkoutInputClass;

function formatDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
}

export default function TicketCheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [info, setInfo] = useState<TicketsInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [promo, setPromo] = useState("");
  const [appliedPromo, setAppliedPromo] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [buyer, setBuyer] = useState<Person>(EMPTY_PERSON);
  const [phone, setPhone] = useState("");
  const [others, setOthers] = useState<Person[]>([]);
  const [accessCode, setAccessCode] = useState("");
  const [terms, setTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [billing, setBilling] = useState(EMPTY_BILLING);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    publicGet<TicketsInfo>(`/public/events/${id}/tickets/`)
      .then((data) => {
        setInfo(data);
        // ?t=<ticket type id> comes from the landing page Tickets block.
        const wanted = new URLSearchParams(window.location.search).get("t");
        const picked = wanted ? data.ticket_types.find((t) => t.id === wanted && t.state === "on_sale") : undefined;
        const first = data.ticket_types.find((t) => t.state === "on_sale");
        if (picked) setQty({ [picked.id]: Math.max(picked.min_per_order, 1) });
        else if (first && data.ticket_types.length === 1) setQty({ [first.id]: first.min_per_order });
      })
      .catch((err: Error) => setLoadError(err.message));
  }, [id]);

  const selections = useMemo(
    () => Object.entries(qty).filter(([, n]) => n > 0).map(([ticket_type_id, quantity]) => ({ ticket_type_id, quantity })),
    [qty],
  );
  const ticketCount = selections.reduce((sum, s) => sum + s.quantity, 0);

  useEffect(() => {
    setOthers((prev) => Array.from({ length: Math.max(ticketCount - 1, 0) }, (_, i) => prev[i] ?? EMPTY_PERSON));
  }, [ticketCount]);

  useEffect(() => {
    if (!selections.length) {
      setQuote(null);
      setQuoteError(null);
      return;
    }
    const t = setTimeout(() => {
      publicPost<Quote>(`/public/events/${id}/tickets/quote/`, { items: selections, promo_code: appliedPromo })
        .then((q) => {
          setQuote(q);
          setQuoteError(null);
        })
        .catch((err: CheckoutError) => {
          setQuote(null);
          setQuoteError(err.message);
          if (err.field === "promo_code") setAppliedPromo("");
        });
    }, 200);
    return () => clearTimeout(t);
  }, [id, selections, appliedPromo]);

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center">
          <h1 className="text-lg font-semibold text-gray-900">Tickets aren&apos;t available</h1>
          <p className="mt-1 text-sm text-gray-600">{loadError}</p>
        </div>
      </div>
    );
  }
  if (!info) return <div className="min-h-screen bg-gray-50" />;

  const currency = info.currency;
  const soldOut = info.spots_left === 0;
  const closed = !info.registration_open || info.invite_only || soldOut;
  const consent = info.consent || {};
  const hasTerms = Boolean(consent.terms_text || consent.terms_url);

  const setPerson = (index: number, key: keyof Person, value: string) =>
    setOthers((rows) => rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selections.length) return setError("Choose at least one ticket.");
    if (hasTerms && consent.terms_required && !terms) return setError("Please accept the event terms.");
    setSubmitting(true);
    setError(null);
    try {
      const consents: Record<string, boolean> = {};
      if (hasTerms) consents.terms = terms;
      if (consent.marketing_text) consents.marketing = marketing;
      const res = await publicPost<{ order: PublicOrder; access_token: string; next: NextStep }>(
        `/public/events/${id}/orders/`,
        {
          items: selections,
          promo_code: appliedPromo,
          buyer,
          phone,
          attendees: [buyer, ...others],
          consents,
          access_code: accessCode,
          billing: billingBody(billing),
        },
      );
      const { order, access_token: token, next } = res;
      if (next.type === "redirect") {
        window.location.href = next.url;
        return;
      }
      if (next.type === "razorpay") {
        const paid = await payWithRazorpay(next, order.number, token);
        if (!paid) setSubmitting(false);
      }
      router.push(orderPagePath(order.number, token));
    } catch (err: unknown) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  };

  const payLabel = !quote
    ? "Choose tickets"
    : quote.total_cents === 0
      ? "Get tickets"
      : `Pay ${formatMoney(quote.total_cents, currency)}`;

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
        <Link href={`/e/${id}`} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft className="h-4 w-4" /> Back to event
        </Link>
        <div className="mt-4">
          {info.event.workspace_name ? (
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">{info.event.workspace_name}</p>
          ) : null}
          <h1 className="mt-1 text-2xl font-bold text-gray-900 sm:text-3xl">{info.event.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600">
            {info.event.start_date ? (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-primary" /> {formatDate(info.event.start_date)}
              </span>
            ) : null}
            {info.event.venue_name ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-primary" /> {info.event.venue_name}
                {info.event.city ? `, ${info.event.city}` : ""}
              </span>
            ) : null}
          </p>
        </div>

        {info.test_mode ? (
          <p className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
            Test mode: no real payment is taken.
          </p>
        ) : null}

        {closed ? (
          <div className="mt-6 rounded-2xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-700">
            {soldOut
              ? "This event is sold out."
              : info.invite_only
                ? "This event is invite only."
                : "Ticket sales for this event are closed."}
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
            <div className="space-y-6">
              <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-semibold text-gray-900">Tickets</h2>
                {info.tax ? (
                  <p className="text-xs text-gray-500">
                    {info.tax.inclusive
                      ? `Prices include ${info.tax.name} (${info.tax.rate}%).`
                      : `${info.tax.name} (${info.tax.rate}%) is added at checkout.`}
                  </p>
                ) : null}
                <ul className="mt-3 divide-y divide-gray-100">
                  {info.ticket_types.map((t) => {
                    const n = qty[t.id] ?? 0;
                    const available = t.state === "on_sale";
                    return (
                      <li key={t.id} className="flex items-center gap-4 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-gray-900">{t.name}</p>
                          {t.description ? <p className="text-sm text-gray-500">{t.description}</p> : null}
                          <p className="mt-0.5 text-sm font-semibold text-gray-900">
                            {t.price_cents ? formatMoney(t.price_cents, currency) : "Free"}
                            {!available ? (
                              <span className="ml-2 text-xs font-medium text-gray-500">
                                {t.state === "sold_out" ? "Sold out" : t.state === "not_started" ? "Not on sale yet" : "Sales ended"}
                              </span>
                            ) : t.remaining != null ? (
                              <span className="ml-2 text-xs font-medium text-amber-700">{t.remaining} left</span>
                            ) : null}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Fewer ${t.name}`}
                            disabled={!available || n === 0}
                            onClick={() => setQty((q) => ({ ...q, [t.id]: n <= t.min_per_order ? 0 : n - 1 }))}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-700 disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="w-6 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                            {n}
                          </span>
                          <button
                            type="button"
                            aria-label={`More ${t.name}`}
                            disabled={!available || n >= t.max_per_order}
                            onClick={() => setQty((q) => ({ ...q, [t.id]: n === 0 ? t.min_per_order : n + 1 }))}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-700 disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-semibold text-gray-900">Your details</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input required placeholder="First name" aria-label="First name" value={buyer.first_name} onChange={(e) => setBuyer({ ...buyer, first_name: e.target.value })} className={inputClass} />
                  <input placeholder="Last name" aria-label="Last name" value={buyer.last_name} onChange={(e) => setBuyer({ ...buyer, last_name: e.target.value })} className={inputClass} />
                  <input required type="email" placeholder="Email" aria-label="Email" value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} className={inputClass} />
                  <input placeholder="Phone (optional)" aria-label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
                  <input placeholder="Company (optional)" aria-label="Company" value={buyer.company} onChange={(e) => setBuyer({ ...buyer, company: e.target.value })} className={cn(inputClass, "sm:col-span-2")} />
                </div>
                <p className="text-xs text-gray-500">Your ticket and receipt are sent to this email.</p>
              </section>

              {others.length ? (
                <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                  <div>
                    <h2 className="text-base font-semibold text-gray-900">Who are the other tickets for?</h2>
                    <p className="text-xs text-gray-500">Each person gets their own ticket and check-in code.</p>
                  </div>
                  {others.map((p, i) => (
                    <div key={i} className="grid gap-3 sm:grid-cols-3">
                      <input required placeholder={`Ticket ${i + 2}: first name`} aria-label={`Ticket ${i + 2} first name`} value={p.first_name} onChange={(e) => setPerson(i, "first_name", e.target.value)} className={inputClass} />
                      <input placeholder="Last name" aria-label={`Ticket ${i + 2} last name`} value={p.last_name} onChange={(e) => setPerson(i, "last_name", e.target.value)} className={inputClass} />
                      <input required type="email" placeholder="Email" aria-label={`Ticket ${i + 2} email`} value={p.email} onChange={(e) => setPerson(i, "email", e.target.value)} className={inputClass} />
                    </div>
                  ))}
                </section>
              ) : null}

              {quote && quote.total_cents > 0 ? <BillingFields value={billing} onChange={setBilling} /> : null}

              {info.requires_access_code || hasTerms || consent.marketing_text ? (
                <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                  {info.requires_access_code ? (
                    <label className="block space-y-1.5">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-gray-900">
                        <Lock className="h-3.5 w-3.5 text-gray-500" /> Access code
                      </span>
                      <input required value={accessCode} onChange={(e) => setAccessCode(e.target.value)} className={inputClass} autoComplete="off" />
                    </label>
                  ) : null}
                  {hasTerms ? (
                    <label className="flex items-start gap-2 text-sm text-gray-700">
                      <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-gray-300" />
                      <span>
                        {consent.terms_text || "I agree to the event terms."}{" "}
                        {consent.terms_url ? (
                          <a href={consent.terms_url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
                            Read the terms
                          </a>
                        ) : null}
                        {consent.terms_required ? <span className="text-red-500"> *</span> : null}
                      </span>
                    </label>
                  ) : null}
                  {consent.marketing_text ? (
                    <label className="flex items-start gap-2 text-sm text-gray-700">
                      <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-gray-300" />
                      <span>{consent.marketing_text}</span>
                    </label>
                  ) : null}
                </section>
              ) : null}
            </div>

            <aside className="h-fit space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm lg:sticky lg:top-6">
              <h2 className="text-base font-semibold text-gray-900">Order summary</h2>
              {quote ? (
                <PriceLines totals={quote} currency={currency} />
              ) : (
                <p className="text-sm text-gray-500">{quoteError || "Choose your tickets to see the total."}</p>
              )}
              {quote && quoteError ? <p className="text-sm text-red-600">{quoteError}</p> : null}

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    value={promo}
                    onChange={(e) => setPromo(e.target.value.toUpperCase())}
                    placeholder="Promo code"
                    aria-label="Promo code"
                    className={cn(inputClass, "h-10 pl-9 font-mono uppercase")}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setAppliedPromo(promo.trim())}
                  disabled={!promo.trim() || !selections.length}
                  className="h-10 rounded-lg border border-gray-200 px-3 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                >
                  Apply
                </button>
              </div>
              {appliedPromo && quote?.discount_cents ? (
                <p className="text-xs text-emerald-700">Code {appliedPromo} applied.</p>
              ) : null}

              {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
              <button
                type="submit"
                disabled={submitting || !quote}
                className="flex h-12 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? "Working…" : payLabel}
              </button>
              {quote && quote.total_cents > 0 ? (
                <p className="text-center text-xs text-gray-500">
                  {info.test_mode
                    ? "You'll confirm a test payment on the next page."
                    : info.gateway === "razorpay"
                      ? "Secure payment by Razorpay. Your tickets are held for 15 minutes."
                      : "Secure payment by Stripe. Your tickets are held for 15 minutes."}
                </p>
              ) : null}
            </aside>
          </form>
        )}
      </div>
    </div>
  );
}
