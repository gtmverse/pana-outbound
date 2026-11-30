"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Calendar, Check, MapPin, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { BillingFields, PriceLines, checkoutInputClass } from "@/components/events/CheckoutParts";
import {
  EMPTY_BILLING,
  billingBody,
  formatMoney,
  orderPagePath,
  payWithRazorpay,
  publicGet,
  publicPost,
  type BoothsInfo,
  type NextStep,
  type PublicOrder,
  type Quote,
} from "@/lib/ticketCheckout";

const TIER_LABELS: Record<string, string> = {
  platinum: "Platinum",
  gold: "Gold",
  silver: "Silver",
  bronze: "Bronze",
  partner: "Partner",
  exhibitor: "Exhibitor",
};

function formatDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
}

export default function ExhibitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [info, setInfo] = useState<BoothsInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [packageId, setPackageId] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [company, setCompany] = useState({ company_name: "", website: "", description: "" });
  const [buyer, setBuyer] = useState({ first_name: "", last_name: "", email: "" });
  const [phone, setPhone] = useState("");
  const [billing, setBilling] = useState(EMPTY_BILLING);
  const [terms, setTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    publicGet<BoothsInfo>(`/public/events/${id}/booths/`)
      .then((data) => {
        setInfo(data);
        const open = data.packages.filter((p) => !p.sold_out);
        // ?package=<id> comes from the landing page Exhibitor booths block.
        const wanted = new URLSearchParams(window.location.search).get("package");
        const picked = wanted ? open.find((p) => p.id === wanted) : undefined;
        if (picked) setPackageId(picked.id);
        else if (open.length === 1) setPackageId(open[0].id);
      })
      .catch((err: Error) => setLoadError(err.message));
  }, [id]);

  useEffect(() => {
    if (!packageId) {
      setQuote(null);
      return;
    }
    publicPost<Quote>(`/public/events/${id}/booths/quote/`, { package_id: packageId })
      .then((q) => {
        setQuote(q);
        setError(null);
      })
      .catch((err: Error) => {
        setQuote(null);
        setError(err.message);
      });
  }, [id, packageId]);

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center">
          <h1 className="text-lg font-semibold text-gray-900">Booths aren&apos;t available</h1>
          <p className="mt-1 text-sm text-gray-600">{loadError}</p>
        </div>
      </div>
    );
  }
  if (!info) return <div className="min-h-screen bg-gray-50" />;

  const currency = info.currency;
  const consent = info.consent || {};
  const hasTerms = Boolean(consent.terms_text || consent.terms_url);
  const selected = info.packages.find((p) => p.id === packageId) ?? null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packageId) return setError("Choose a package.");
    if (hasTerms && consent.terms_required && !terms) return setError("Please accept the event terms.");
    setSubmitting(true);
    setError(null);
    try {
      const res = await publicPost<{ order: PublicOrder; access_token: string; next: NextStep }>(
        `/public/events/${id}/booth-orders/`,
        {
          package_id: packageId,
          buyer,
          phone,
          company,
          billing: billingBody(billing),
          consents: hasTerms ? { terms } : {},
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

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
        <Link href={`/e/${id}`} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft className="h-4 w-4" /> Back to event
        </Link>
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">Exhibit at</p>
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
          <p className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">Test mode: no real payment is taken.</p>
        ) : null}

        {info.packages.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-700">
            Booth bookings aren&apos;t open for this event.
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
            <div className="space-y-6">
              <section className="space-y-3">
                <h2 className="text-base font-semibold text-gray-900">Choose a package</h2>
                {info.tax ? (
                  <p className="text-xs text-gray-500">
                    {info.tax.inclusive
                      ? `Prices include ${info.tax.name} (${info.tax.rate}%).`
                      : `${info.tax.name} (${info.tax.rate}%) is added at checkout.`}
                  </p>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  {info.packages.map((p) => {
                    const active = p.id === packageId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={p.sold_out}
                        onClick={() => setPackageId(p.id)}
                        aria-pressed={active}
                        className={cn(
                          "rounded-2xl border bg-white p-5 text-left shadow-sm transition-all disabled:cursor-not-allowed disabled:opacity-50",
                          active ? "border-primary ring-2 ring-primary/20" : "border-gray-200 hover:border-gray-300",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{TIER_LABELS[p.tier] ?? p.tier}</p>
                            <p className="mt-0.5 font-semibold text-gray-900">{p.name}</p>
                          </div>
                          <p className="text-right text-base font-bold text-gray-900">
                            {p.price_cents ? formatMoney(p.price_cents, currency) : "Free"}
                          </p>
                        </div>
                        {p.description ? <p className="mt-2 text-sm text-gray-600">{p.description}</p> : null}
                        {p.includes.length ? (
                          <ul className="mt-3 space-y-1">
                            {p.includes.map((line) => (
                              <li key={line} className="flex items-start gap-1.5 text-sm text-gray-700">
                                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> {line}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <p className="mt-3 flex flex-wrap gap-x-3 text-xs text-gray-500">
                          {p.team_size ? (
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-3.5 w-3.5" /> {p.team_size} booth staff
                            </span>
                          ) : null}
                          {p.sold_out ? (
                            <span className="font-medium text-red-600">Sold out</span>
                          ) : p.remaining != null ? (
                            <span className="font-medium text-amber-700">{p.remaining} left</span>
                          ) : null}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-semibold text-gray-900">Your company</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input required placeholder="Company name" aria-label="Company name" value={company.company_name} onChange={(e) => setCompany({ ...company, company_name: e.target.value })} className={checkoutInputClass} />
                  <input placeholder="Website (optional)" aria-label="Website" value={company.website} onChange={(e) => setCompany({ ...company, website: e.target.value })} className={checkoutInputClass} />
                  <textarea
                    placeholder="What will you show at your booth? (optional)"
                    aria-label="Company description"
                    rows={2}
                    value={company.description}
                    onChange={(e) => setCompany({ ...company, description: e.target.value })}
                    className={cn(checkoutInputClass, "h-auto py-2 sm:col-span-2")}
                  />
                </div>
              </section>

              <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-semibold text-gray-900">Booth contact</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input required placeholder="First name" aria-label="First name" value={buyer.first_name} onChange={(e) => setBuyer({ ...buyer, first_name: e.target.value })} className={checkoutInputClass} />
                  <input placeholder="Last name" aria-label="Last name" value={buyer.last_name} onChange={(e) => setBuyer({ ...buyer, last_name: e.target.value })} className={checkoutInputClass} />
                  <input required type="email" placeholder="Work email" aria-label="Email" value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} className={checkoutInputClass} />
                  <input placeholder="Phone (optional)" aria-label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} className={checkoutInputClass} />
                </div>
                <p className="text-xs text-gray-500">
                  After payment, this person is invited to the exhibitor portal to add the booth team and capture leads.
                </p>
              </section>

              {quote && quote.total_cents > 0 ? <BillingFields value={billing} onChange={setBilling} /> : null}

              {hasTerms ? (
                <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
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
                </section>
              ) : null}
            </div>

            <aside className="h-fit space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm lg:sticky lg:top-6">
              <h2 className="text-base font-semibold text-gray-900">Booking summary</h2>
              {quote && selected ? (
                <PriceLines totals={quote} currency={currency} />
              ) : (
                <p className="text-sm text-gray-500">Choose a package to see the total.</p>
              )}
              {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
              <button
                type="submit"
                disabled={submitting || !quote}
                className="flex h-12 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting
                  ? "Working…"
                  : !quote
                    ? "Choose a package"
                    : quote.total_cents
                      ? `Book and pay ${formatMoney(quote.total_cents, currency)}`
                      : "Book booth"}
              </button>
              {quote && quote.total_cents > 0 ? (
                <p className="text-center text-xs text-gray-500">
                  {info.test_mode
                    ? "You'll confirm a test payment on the next page."
                    : `Secure payment by ${info.gateway === "razorpay" ? "Razorpay" : "Stripe"}. The booth is held for 15 minutes.`}
                </p>
              ) : null}
            </aside>
          </form>
        )}
      </div>
    </div>
  );
}
