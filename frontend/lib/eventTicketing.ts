/**
 * Ticketing for owned events (organiser side): payouts, ticket types, promo codes, orders.
 */

import apiClient from "@/lib/apiClient";

export type Gateway = "stripe" | "razorpay";

export type PayoutStatus = {
  status: "not_started" | "pending" | "active" | "restricted";
  gateway: Gateway | null;
  is_test_mode?: boolean;
  can_take_payments?: boolean;
  business_name?: string;
  contact_email?: string;
  country?: string;
  account_hint?: string;
  currencies?: string[] | null;
  onboarding_url?: string | null;
};

export type TicketType = {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  currency: string;
  quantity: number | null;
  min_per_order: number;
  max_per_order: number;
  sales_start: string | null;
  sales_end: string | null;
  is_active: boolean;
  is_hidden: boolean;
  sort_order: number;
  sold: number;
  remaining: number | null;
  on_sale: "on_sale" | "not_started" | "ended" | "sold_out" | "inactive";
};

export type TicketTypeInput = Partial<
  Pick<
    TicketType,
    | "name"
    | "description"
    | "price_cents"
    | "quantity"
    | "min_per_order"
    | "max_per_order"
    | "sales_start"
    | "sales_end"
    | "is_active"
    | "is_hidden"
  >
>;

export type PromoCode = {
  id: string;
  code: string;
  percent_off: number | null;
  amount_off_cents: number | null;
  max_uses: number | null;
  times_used: number;
  valid_from: string | null;
  valid_until: string | null;
  ticket_type_ids: string[];
  is_active: boolean;
};

export type OrderStatus =
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "cancelled"
  | "refunded"
  | "partially_refunded";

export type OrderTicket = {
  id: string;
  name: string;
  email: string;
  ticket_type: string;
  status: string;
  ticket_code: string;
  transfer_history: { name: string; email: string; at: string }[];
  refund_amount_cents: number;
};

export type Order = {
  id: string;
  number: string;
  kind: "tickets" | "booth";
  status: OrderStatus;
  provider: "free" | "stripe" | "razorpay" | "mock" | "external";
  buyer_first_name: string;
  buyer_last_name: string;
  buyer_email: string;
  buyer_phone: string;
  items: { ticket_type_id?: string; booth_package_id?: string; name: string; unit_price_cents: number; quantity: number }[];
  promo_code: string;
  currency: string;
  subtotal_cents: number;
  discount_cents: number;
  platform_fee_cents: number;
  fee_mode: "absorb" | "pass";
  tax_cents: number;
  tax_name: string;
  tax_rate: string;
  tax_inclusive: boolean;
  total_cents: number;
  organizer_amount_cents: number;
  refunded_cents: number;
  invoice_number: string;
  billing: { company?: string; tax_id?: string; address?: string };
  booth_details: { company_name?: string; website?: string; description?: string };
  booth_package_name: string;
  exhibitor_id: string | null;
  receipt_url: string;
  paid_at: string | null;
  created_at: string;
  tickets: OrderTicket[] | null;
  /** Set when the sale was paid on the organiser's own site (provider "external"). */
  external_order_id: string;
  external_payment: { provider?: string; payment_id?: string; reference?: string; paid_at?: string };
};

export type RefundRequest = {
  id: string;
  status: "pending" | "approved" | "declined";
  reason: string;
  amount_cents: number;
  decision_note: string;
  decided_at: string | null;
  created_at: string;
  order_id: string;
  order_number: string;
  currency: string;
  holder_name: string;
  holder_email: string;
  ticket_type: string;
  estimated_amount_cents: number;
  decided_by_name: string;
};

export type BoothPackage = {
  id: string;
  name: string;
  description: string;
  tier: string;
  price_cents: number;
  currency: string;
  quantity: number | null;
  includes: string[];
  team_size: number | null;
  is_active: boolean;
  sort_order: number;
  sold: number;
  remaining: number | null;
};

export type BoothPackageInput = Partial<
  Pick<BoothPackage, "name" | "description" | "tier" | "price_cents" | "quantity" | "includes" | "team_size" | "is_active">
>;

export type SalesSummary = {
  currency: string;
  gross_cents: number;
  platform_fee_cents: number;
  refunded_cents: number;
  net_cents: number;
  paid_orders: number;
  tickets_sold: number;
  pending_orders: number;
  by_type: { id: string; name: string; sold: number; revenue_cents: number }[];
  tax_cents: number;
  booths: { booths_sold: number; gross_cents: number; refunded_cents: number };
  pending_refund_requests: number;
  payouts: PayoutStatus;
  fee_mode: "absorb" | "pass";
  fee_percent: number;
};

const ZERO_DECIMAL = new Set(["JPY", "KRW"]);

export function minorUnits(currency: string): number {
  return ZERO_DECIMAL.has((currency || "").toUpperCase()) ? 0 : 2;
}

export function formatMoney(cents: number, currency: string): string {
  const digits = minorUnits(currency);
  const value = digits ? cents / 100 : cents;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "USD",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(digits)}`;
  }
}

/** "12.50" → 1250 (or 1250 for zero-decimal currencies). Returns null when invalid. */
export function parseMoney(input: string, currency: string): number | null {
  const clean = (input || "").replace(/[^0-9.]/g, "");
  if (!clean) return 0;
  const value = Number(clean);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(minorUnits(currency) ? value * 100 : value);
}

export function toMajor(cents: number, currency: string): string {
  const digits = minorUnits(currency);
  return digits ? (cents / 100).toFixed(digits) : String(cents);
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Awaiting payment",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  cancelled: "Cancelled",
  refunded: "Refunded",
  partially_refunded: "Partly refunded",
};

export function orderStatusTone(status: string): string {
  switch (status) {
    case "paid":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "pending":
      return "bg-amber-50 text-amber-700 ring-amber-200";
    case "partially_refunded":
    case "refunded":
      return "bg-violet-50 text-violet-700 ring-violet-200";
    default:
      return "bg-gray-100 text-gray-600 ring-gray-200";
  }
}

export const ON_SALE_LABELS: Record<TicketType["on_sale"], string> = {
  on_sale: "On sale",
  not_started: "Not on sale yet",
  ended: "Sales ended",
  sold_out: "Sold out",
  inactive: "Off",
};

export const CURRENCIES = [
  "USD", "EUR", "GBP", "INR", "AUD", "CAD", "SGD", "AED", "NZD", "CHF", "SEK", "NOK", "DKK",
  "PLN", "ZAR", "BRL", "MXN", "HKD", "MYR", "THB", "PHP", "JPY", "KRW",
];

const ev = (ws: string, eventId: string) => `/v1/${ws}/events/${eventId}`;

export const getPayouts = (ws: string): Promise<PayoutStatus> => apiClient.get(`/v1/${ws}/events/payouts/`);
export const disconnectPayouts = (ws: string): Promise<PayoutStatus> => apiClient.delete(`/v1/${ws}/events/payouts/`);
export const startPayouts = (ws: string, data: Record<string, string>): Promise<PayoutStatus> =>
  apiClient.post(`/v1/${ws}/events/payouts/`, data);

export const getSalesSummary = (ws: string, eventId: string): Promise<SalesSummary> =>
  apiClient.get(`${ev(ws, eventId)}/tickets/summary/`);

export const listTicketTypes = (ws: string, eventId: string): Promise<TicketType[]> =>
  apiClient.get(`${ev(ws, eventId)}/ticket-types/`);
export const createTicketType = (ws: string, eventId: string, data: TicketTypeInput): Promise<TicketType> =>
  apiClient.post(`${ev(ws, eventId)}/ticket-types/`, data);
export const updateTicketType = (ws: string, eventId: string, id: string, data: TicketTypeInput): Promise<TicketType> =>
  apiClient.patch(`${ev(ws, eventId)}/ticket-types/${id}/`, data);
export const deleteTicketType = (ws: string, eventId: string, id: string): Promise<null> =>
  apiClient.delete(`${ev(ws, eventId)}/ticket-types/${id}/`);

export const listPromoCodes = (ws: string, eventId: string): Promise<PromoCode[]> =>
  apiClient.get(`${ev(ws, eventId)}/promo-codes/`);
export const createPromoCode = (ws: string, eventId: string, data: Partial<PromoCode>): Promise<PromoCode> =>
  apiClient.post(`${ev(ws, eventId)}/promo-codes/`, data);
export const updatePromoCode = (ws: string, eventId: string, id: string, data: Partial<PromoCode>): Promise<PromoCode> =>
  apiClient.patch(`${ev(ws, eventId)}/promo-codes/${id}/`, data);
export const deletePromoCode = (ws: string, eventId: string, id: string): Promise<null> =>
  apiClient.delete(`${ev(ws, eventId)}/promo-codes/${id}/`);

export const listOrders = (
  ws: string,
  eventId: string,
  params: {
    q?: string;
    status?: string;
    kind?: string;
    page?: number;
    page_size?: number;
  } = {},
): Promise<{ count: number; results: Order[] }> => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && qs.set(k, String(v)));
  return apiClient.get(`${ev(ws, eventId)}/orders/${qs.toString() ? `?${qs}` : ""}`);
};
export const getOrder = (ws: string, eventId: string, id: string): Promise<Order> =>
  apiClient.get(`${ev(ws, eventId)}/orders/${id}/`);
export const refundOrder = (ws: string, eventId: string, id: string, amountCents?: number): Promise<Order> =>
  apiClient.post(`${ev(ws, eventId)}/orders/${id}/refund/`, amountCents == null ? {} : { amount_cents: amountCents });
export const refundTicket = (ws: string, eventId: string, orderId: string, participantId: string): Promise<Order> =>
  apiClient.post(`${ev(ws, eventId)}/orders/${orderId}/tickets/${participantId}/refund/`, {});

export const listRefundRequests = (ws: string, eventId: string, status?: string): Promise<RefundRequest[]> =>
  apiClient.get(`${ev(ws, eventId)}/refund-requests/${status ? `?status=${status}` : ""}`);
export const decideRefundRequest = (
  ws: string,
  eventId: string,
  id: string,
  decision: "approve" | "decline",
  note = "",
): Promise<RefundRequest> => apiClient.post(`${ev(ws, eventId)}/refund-requests/${id}/${decision}/`, { note });

export const listBoothPackages = (ws: string, eventId: string): Promise<BoothPackage[]> =>
  apiClient.get(`${ev(ws, eventId)}/booth-packages/`);
export const createBoothPackage = (ws: string, eventId: string, data: BoothPackageInput): Promise<BoothPackage> =>
  apiClient.post(`${ev(ws, eventId)}/booth-packages/`, data);
export const updateBoothPackage = (ws: string, eventId: string, id: string, data: BoothPackageInput): Promise<BoothPackage> =>
  apiClient.patch(`${ev(ws, eventId)}/booth-packages/${id}/`, data);
export const deleteBoothPackage = (ws: string, eventId: string, id: string): Promise<null> =>
  apiClient.delete(`${ev(ws, eventId)}/booth-packages/${id}/`);
