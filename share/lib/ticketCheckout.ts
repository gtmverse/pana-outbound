/** Public ticket checkout helpers (Stripe redirect, Razorpay Checkout, test mode). */

import { API_URL } from "@/lib/api";

export type PublicTicketType = {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  min_per_order: number;
  max_per_order: number;
  remaining: number | null;
  state: "on_sale" | "not_started" | "ended" | "sold_out" | "inactive";
  sales_end: string | null;
};

export type TicketsInfo = {
  event: {
    id: string;
    name: string;
    start_date: string | null;
    start_time: string | null;
    end_date: string | null;
    venue_name: string;
    city: string;
    cover_image: string;
    workspace_name: string;
  };
  currency: string;
  fee_mode: "absorb" | "pass";
  fee_percent: number;
  registration_open: boolean;
  invite_only: boolean;
  requires_access_code: boolean;
  spots_left: number | null;
  gateway: "stripe" | "razorpay" | null;
  test_mode: boolean;
  consent: Consent;
  tax: TaxInfo | null;
  ticket_types: PublicTicketType[];
};

export type Consent = { terms_text?: string; terms_url?: string; terms_required?: boolean; marketing_text?: string };
export type TaxInfo = { name: string; rate: number; inclusive: boolean };
export type Billing = { company: string; tax_id: string; address: string };
export const EMPTY_BILLING: Billing = { company: "", tax_id: "", address: "" };

export type PublicBoothPackage = {
  id: string;
  name: string;
  description: string;
  tier: string;
  price_cents: number;
  includes: string[];
  team_size: number | null;
  remaining: number | null;
  sold_out: boolean;
};

export type BoothsInfo = {
  event: TicketsInfo["event"];
  currency: string;
  fee_mode: "absorb" | "pass";
  gateway: "stripe" | "razorpay" | null;
  test_mode: boolean;
  consent: Consent;
  tax: TaxInfo | null;
  packages: PublicBoothPackage[];
};

export type QuoteItem = {
  ticket_type_id?: string;
  booth_package_id?: string;
  name: string;
  unit_price_cents: number;
  quantity: number;
};

export type Quote = {
  items: QuoteItem[];
  currency: string;
  subtotal_cents: number;
  discount_cents: number;
  fee_cents: number;
  tax_cents: number;
  tax_name: string;
  tax_rate: number;
  tax_inclusive: boolean;
  total_cents: number;
  ticket_count: number;
};

export type NextStep =
  | { type: "none" }
  | { type: "test" }
  | { type: "redirect"; url: string }
  | {
      type: "razorpay";
      key_id: string;
      order_id: string;
      amount: number;
      currency: string;
      name: string;
      prefill: { name: string; email: string; contact: string };
      /** Seconds until the seat hold ends; Checkout closes itself then. */
      timeout?: number | null;
    };

export type PublicOrder = {
  number: string;
  kind: "tickets" | "booth";
  status: "pending" | "paid" | "failed" | "expired" | "cancelled" | "refunded" | "partially_refunded";
  provider: "free" | "stripe" | "razorpay" | "mock";
  currency: string;
  items: Quote["items"];
  subtotal_cents: number;
  discount_cents: number;
  fee_cents: number;
  tax_cents: number;
  tax_name: string;
  tax_rate: number;
  tax_inclusive: boolean;
  total_cents: number;
  refunded_cents: number;
  invoice_number: string;
  receipt_url: string;
  booth: { package: string; company_name: string } | null;
  buyer_email: string;
  buyer_name: string;
  expires_at: string | null;
  paid_at: string | null;
  event: { id: string; name: string; start_date: string | null };
  tickets: { name: string; email: string; ticket_type: string; status: string; transferred: boolean; portal_url: string }[];
  order_url: string;
};

const ZERO_DECIMAL = new Set(["JPY", "KRW"]);

export function formatMoney(cents: number, currency: string): string {
  const digits = ZERO_DECIMAL.has(currency) ? 0 : 2;
  const value = digits ? cents / 100 : cents;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(digits)}`;
  }
}

export class CheckoutError extends Error {
  code?: string;
  field?: string;
  constructor(message: string, code?: string, field?: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}

export async function publicPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      (typeof data.detail === "string" && data.detail) ||
      (res.status === 429 ? "Too many attempts. Please wait a minute." : "Something went wrong. Please try again.");
    throw new CheckoutError(message, data.code as string | undefined, data.field as string | undefined);
  }
  return data as T;
}

export async function publicGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new CheckoutError((data.detail as string) || "Not found", data.code as string | undefined);
  return data as T;
}

export function taxLabel(t: { tax_name: string; tax_rate: number; tax_inclusive: boolean }): string {
  return `${t.tax_name || "Tax"} ${t.tax_rate}%${t.tax_inclusive ? " (included)" : ""}`;
}

/** Billing details for the order body; empty fields are left out. */
export function billingBody(billing: Billing): Partial<Billing> {
  return Object.fromEntries(Object.entries(billing).filter(([, v]) => v.trim())) as Partial<Billing>;
}

export function orderPagePath(number: string, token: string): string {
  return `/orders/${encodeURIComponent(number)}?token=${encodeURIComponent(token)}`;
}

type RazorpayHandlerResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayInstance = { open: () => void; on: (event: string, cb: () => void) => void };

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

function loadRazorpayScript(): Promise<void> {
  if (typeof window !== "undefined" && window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new CheckoutError("Couldn't load Razorpay. Check your connection and try again."));
    document.body.appendChild(script);
  });
}

/** Open Razorpay Checkout; resolves with the verified order, or null if the buyer closed it. */
export async function payWithRazorpay(
  next: Extract<NextStep, { type: "razorpay" }>,
  number: string,
  token: string,
): Promise<PublicOrder | null> {
  await loadRazorpayScript();
  return new Promise((resolve, reject) => {
    const instance = new window.Razorpay!({
      key: next.key_id,
      order_id: next.order_id,
      amount: next.amount,
      currency: next.currency,
      name: next.name,
      prefill: next.prefill,
      ...(next.timeout ? { timeout: next.timeout } : {}),
      theme: { color: "#ff5400" },
      handler: async (response: RazorpayHandlerResponse) => {
        try {
          const res = await publicPost<{ order: PublicOrder }>(`/public/orders/${encodeURIComponent(number)}/razorpay/`, {
            token,
            ...response,
          });
          resolve(res.order);
        } catch (err) {
          reject(err);
        }
      },
      modal: { ondismiss: () => resolve(null) },
    });
    instance.open();
  });
}
