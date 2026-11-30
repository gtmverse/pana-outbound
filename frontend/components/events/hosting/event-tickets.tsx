import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgePercent,
  Banknote,
  BarChart3,
  CalendarClock,
  Check,
  Coins,
  CreditCard,
  EyeOff,
  ExternalLink,
  Landmark,
  Loader2,
  MoreHorizontal,
  Pencil,
  Percent,
  Plus,
  ReceiptText,
  Search,
  ShoppingBag,
  Ticket,
  Trash2,
  Undo2,
  Unplug,
  Wallet,
} from "lucide-react";
import { SiRazorpay, SiStripe } from "react-icons/si";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SectionLoader } from "@/components/ui/loader";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  TableListPagination,
} from "@/components/ui/table-list-pagination";
import { EventTabEmptyState } from "@/components/events/event-tab-ui";
import { cn } from "@/lib/utils";
import { getHostingSettings, updateHostingSettings, type HostingSettings } from "@/lib/eventHosting";
import {
  CURRENCIES,
  ON_SALE_LABELS,
  ORDER_STATUS_LABELS,
  createPromoCode,
  createTicketType,
  decideRefundRequest,
  deletePromoCode,
  disconnectPayouts,
  deleteTicketType,
  formatMoney,
  getOrder,
  getPayouts,
  getSalesSummary,
  listOrders,
  listPromoCodes,
  listRefundRequests,
  listTicketTypes,
  orderStatusTone,
  parseMoney,
  refundOrder,
  refundTicket,
  startPayouts,
  toMajor,
  updatePromoCode,
  updateTicketType,
  type Gateway,
  type Order,
  type PromoCode,
  type RefundRequest,
  type SalesSummary,
  type TicketType,
  type TicketTypeInput,
} from "@/lib/eventTicketing";

function errorMessage(err: unknown, fallback: string) {
  return err instanceof Error ? err.message : fallback;
}

function Pill({ children, tone }: { children: React.ReactNode; tone: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", tone)}>
      {children}
    </span>
  );
}

function toLocalInput(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

type Section = "overview" | "types" | "promos" | "orders" | "requests";

// ── Shared building blocks ──────────────────────────────────────────────────

function Card({
  icon: Icon,
  title,
  description,
  action,
  className,
  children,
}: {
  icon: typeof Ticket;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] dark:border-border dark:bg-card",
        className,
      )}
    >
      <header className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-border">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900">
            <Icon className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
            {description ? <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{description}</p> : null}
          </div>
        </div>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function ToggleRow({
  id,
  icon: Icon,
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  icon: typeof Ticket;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
        checked
          ? "border-gray-200 bg-gray-50/70 dark:border-border dark:bg-muted/30"
          : "border-gray-200/70 bg-white hover:bg-gray-50/50 dark:border-border dark:bg-card",
        disabled && "cursor-not-allowed opacity-70",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors",
          checked ? "bg-primary/10 text-primary" : "bg-gray-100 text-gray-400 dark:bg-muted",
        )}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{label}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{description}</span>
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-0.5" />
    </label>
  );
}

function StatTile({ label, value, hint, icon: Icon }: { label: string; value: React.ReactNode; hint?: string; icon: typeof Ticket }) {
  return (
    <div className="flex flex-col rounded-2xl border border-gray-200/90 bg-white p-4 dark:border-border dark:bg-card">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-50 text-gray-400 dark:bg-muted">
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
      </div>
      <span className="mt-2 text-[22px] font-semibold leading-none tracking-tight tabular-nums text-gray-900 dark:text-gray-100">{value}</span>
      {hint ? <span className="mt-2 text-[11px] text-gray-400">{hint}</span> : null}
    </div>
  );
}

/** Net revenue with a bar showing where the gross went. */
function RevenueHero({ summary }: { summary: SalesSummary | undefined }) {
  const currency = summary?.currency ?? "USD";
  const gross = summary?.gross_cents ?? 0;
  const fees = summary?.platform_fee_cents ?? 0;
  const refunds = summary?.refunded_cents ?? 0;
  const net = summary?.net_cents ?? 0;
  const pct = (n: number) => (gross > 0 ? Math.max(0, (n / gross) * 100) : 0);
  const parts = [
    { key: "net", label: "Net to you", cents: net, color: "bg-emerald-500" },
    { key: "fees", label: "Platform fees", cents: fees, color: "bg-amber-400" },
    { key: "refunds", label: "Refunds", cents: refunds, color: "bg-rose-400" },
  ];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-gray-200/90 bg-white p-5 dark:border-border dark:bg-card">
      <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-emerald-400/10 blur-2xl" aria-hidden />
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Net to you</p>
          <p className="mt-1.5 text-[34px] font-semibold leading-none tracking-tight tabular-nums text-gray-900 dark:text-gray-100">
            {summary ? formatMoney(net, currency) : "—"}
          </p>
          <p className="mt-2 text-[11px] text-gray-400">
            From {summary ? formatMoney(gross, currency) : "—"} gross · {summary?.paid_orders ?? 0} paid{" "}
            {(summary?.paid_orders ?? 0) === 1 ? "order" : "orders"}
          </p>
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm">
          <Wallet className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <div className="relative mt-5">
        <div className="flex h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
          {gross > 0
            ? parts.map((p) => (
                <span key={p.key} className={cn("h-full transition-[width] duration-700", p.color)} style={{ width: `${pct(p.cents)}%` }} />
              ))
            : null}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
          {parts.map((p) => (
            <span key={p.key} className="inline-flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400">
              <span className={cn("h-2 w-2 rounded-full", p.color)} aria-hidden />
              {p.label}
              <span className="font-semibold tabular-nums text-gray-800 dark:text-gray-200">{summary ? formatMoney(p.cents, currency) : "—"}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function EventTickets({
  event,
  workspaceId,
  canEdit,
}: {
  event: { id: string; name?: string };
  workspaceId: string;
  canEdit: boolean;
}) {
  const [section, setSection] = useState<Section>("overview");
  const summarySWR = useSWR(["ticket-summary", event.id], () => getSalesSummary(workspaceId, event.id));
  const typesSWR = useSWR(["ticket-types", event.id], () => listTicketTypes(workspaceId, event.id));
  const summary = summarySWR.data;
  const currency = summary?.currency ?? "USD";

  const refreshAll = async () => {
    await Promise.all([summarySWR.mutate(), typesSWR.mutate()]);
  };

  const pendingRequests = summary?.pending_refund_requests ?? 0;
  const sections: { id: Section; label: string; icon: typeof Ticket; count?: number; alert?: boolean }[] = [
    { id: "overview", label: "Overview", icon: Wallet },
    { id: "types", label: "Ticket types", icon: Ticket, count: typesSWR.data?.length },
    { id: "promos", label: "Promo codes", icon: BadgePercent },
    { id: "orders", label: "Orders", icon: ShoppingBag, count: summary?.paid_orders || undefined },
    { id: "requests", label: "Refund requests", icon: ReceiptText, count: pendingRequests || undefined, alert: pendingRequests > 0 },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,2fr)]">
        <RevenueHero summary={summary} />
        <div className="grid gap-3 sm:grid-cols-3">
          <StatTile
            label="Gross sales"
            value={summary ? formatMoney(summary.gross_cents, currency) : "—"}
            hint={summary?.tax_cents ? `Includes ${formatMoney(summary.tax_cents, currency)} tax` : "Before fees and refunds"}
            icon={Banknote}
          />
          <StatTile
            label="Tickets sold"
            value={summary?.tickets_sold ?? "—"}
            hint={summary?.pending_orders ? `${summary.pending_orders} checkouts in progress` : "Paid and free"}
            icon={Ticket}
          />
          <StatTile
            label="Refunded"
            value={summary ? formatMoney(summary.refunded_cents, currency) : "—"}
            hint={pendingRequests ? `${pendingRequests} waiting for you` : "No open requests"}
            icon={ReceiptText}
          />
        </div>
      </div>

      <div className="border-b border-gray-200 dark:border-border" role="tablist" aria-label="Ticketing sections">
        <div className="-mb-px flex gap-1 overflow-x-auto">
          {sections.map((s) => {
            const active = section === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(s.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 pb-3 pt-1 text-sm font-medium transition-colors",
                  active
                    ? "border-gray-900 text-gray-900 dark:border-gray-100 dark:text-gray-100"
                    : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100",
                )}
              >
                <s.icon className="h-4 w-4" aria-hidden />
                {s.label}
                {s.count != null ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums",
                      s.alert
                        ? "bg-primary text-white"
                        : active
                          ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                          : "bg-gray-100 text-gray-500 dark:bg-muted dark:text-gray-400",
                    )}
                  >
                    {s.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {section === "overview" ? (
        <OverviewSection workspaceId={workspaceId} eventId={event.id} canEdit={canEdit} summary={summary} onChanged={refreshAll} />
      ) : null}
      {section === "types" ? (
        <TicketTypesSection
          workspaceId={workspaceId}
          eventId={event.id}
          canEdit={canEdit}
          currency={currency}
          types={typesSWR.data}
          loading={typesSWR.isLoading}
          payoutsReady={Boolean(summary?.payouts?.can_take_payments)}
          onChanged={refreshAll}
          onSetupPayouts={() => setSection("overview")}
        />
      ) : null}
      {section === "promos" ? (
        <PromoCodesSection workspaceId={workspaceId} eventId={event.id} canEdit={canEdit} currency={currency} types={typesSWR.data ?? []} />
      ) : null}
      {section === "orders" ? (
        <OrdersSection workspaceId={workspaceId} eventId={event.id} canEdit={canEdit} onChanged={refreshAll} />
      ) : null}
      {section === "requests" ? (
        <RefundRequestsSection workspaceId={workspaceId} eventId={event.id} canEdit={canEdit} onChanged={refreshAll} />
      ) : null}
    </div>
  );
}

// ── Overview: payouts + settings ────────────────────────────────────────────

// Brand marks for the payout gateways, on each brand's own colour.
const GATEWAY_BRAND: Record<Gateway, { Icon: typeof SiStripe; bg: string; label: string }> = {
  stripe: { Icon: SiStripe, bg: "bg-[#635BFF]", label: "Stripe" },
  razorpay: { Icon: SiRazorpay, bg: "bg-[#072654]", label: "Razorpay" },
};

function GatewayLogo({ gateway, size = "md" }: { gateway: Gateway; size?: "sm" | "md" | "lg" }) {
  const brand = GATEWAY_BRAND[gateway];
  const box = { sm: "h-8 w-8 rounded-lg", md: "h-10 w-10 rounded-xl", lg: "h-11 w-11 rounded-xl" }[size];
  const glyph = { sm: "h-4 w-4", md: "h-5 w-5", lg: "h-[22px] w-[22px]" }[size];
  return (
    <span className={cn("flex shrink-0 items-center justify-center text-white shadow-sm ring-1 ring-black/5", box, brand.bg)} title={brand.label}>
      <brand.Icon className={cn(glyph, gateway === "razorpay" && "text-[#3395FF]")} aria-label={brand.label} />
    </span>
  );
}

const PAYOUT_STEPS = ["Connect", "Verify", "Get paid"] as const;

function payoutStep(status: string | undefined): number {
  if (status === "active") return 3;
  if (status === "pending" || status === "restricted") return 1;
  return 0;
}

function OverviewSection({
  workspaceId,
  eventId,
  canEdit,
  summary,
  onChanged,
}: {
  workspaceId: string;
  eventId: string;
  canEdit: boolean;
  summary: SalesSummary | undefined;
  onChanged: () => Promise<void>;
}) {
  const payoutsSWR = useSWR(["event-payouts", workspaceId], () => getPayouts(workspaceId));
  const settingsSWR = useSWR(["event-hosting-settings", eventId], () => getHostingSettings(workspaceId, eventId));
  const [setup, setSetup] = useState<Gateway | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const payouts = payoutsSWR.data;
  const settings = settingsSWR.data;
  const hasPaidOrders = (summary?.gross_cents ?? 0) > 0 || (summary?.pending_orders ?? 0) > 0;

  const saveSetting = async (patch: Partial<Omit<HostingSettings, "updated_at">>) => {
    try {
      const updated = await updateHostingSettings(workspaceId, eventId, patch);
      await settingsSWR.mutate(updated, { revalidate: false });
      await onChanged();
      toast.success("Saved");
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Could not save"));
    }
  };

  const statusMeta: Record<string, { label: string; tone: string; dot: string }> = {
    not_started: { label: "Not set up", tone: "bg-gray-100 text-gray-600", dot: "bg-gray-400" },
    pending: { label: "Onboarding in progress", tone: "bg-amber-50 text-amber-700", dot: "bg-amber-500" },
    active: { label: "Active", tone: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
    restricted: { label: "Needs attention", tone: "bg-red-50 text-red-700", dot: "bg-red-500" },
  };
  const gatewayName = payouts?.gateway === "razorpay" ? "Razorpay" : "Stripe";
  const step = payoutStep(payouts?.status);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card
        icon={CreditCard}
        title="Get paid"
        description="Where ticket money goes. Shared by every event in this workspace."
        action={
          payouts && payouts.status !== "not_started" ? (
            <div className="flex items-center gap-1.5">
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold", statusMeta[payouts.status].tone)}>
                <span className={cn("h-1.5 w-1.5 rounded-full", statusMeta[payouts.status].dot)} aria-hidden />
                {statusMeta[payouts.status].label}
              </span>
              {canEdit ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Payout account actions">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem onClick={() => payouts.gateway && setSetup(payouts.gateway)}>
                      <Pencil className="mr-2 h-4 w-4" /> Update {gatewayName} details
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setSetup(payouts.gateway === "razorpay" ? "stripe" : "razorpay")}>
                      <ArrowLeftRight className="mr-2 h-4 w-4" /> Switch to {payouts.gateway === "razorpay" ? "Stripe" : "Razorpay"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => setConfirmDisconnect(true)}>
                      <Unplug className="mr-2 h-4 w-4" /> Disconnect {gatewayName}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          ) : null
        }
      >
        {payoutsSWR.isLoading ? (
          <SectionLoader />
        ) : !payouts || payouts.status === "not_started" ? (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">
              Connect a payout account to sell paid tickets. Money from each order goes straight to your account; the platform
              fee ({summary?.fee_percent ?? 2.5}%) is kept automatically. Free tickets work without this.
            </p>
            {canEdit ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["stripe", "Stripe", "Most countries and currencies."],
                    ["razorpay", "Razorpay", "India, Indian rupees only."],
                  ] as const
                ).map(([gw, name, hint]) => (
                  <button
                    key={gw}
                    type="button"
                    onClick={() => setSetup(gw)}
                    className="group flex items-center gap-3 rounded-xl border border-gray-200 p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md dark:border-border"
                  >
                    <GatewayLogo gateway={gw} size="md" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">Connect {name}</span>
                      <span className="block text-xs text-gray-500">{hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <GatewayLogo gateway={payouts.gateway === "razorpay" ? "razorpay" : "stripe"} size="lg" />
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {gatewayName}
                  {payouts.is_test_mode ? (
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">Test mode</span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-gray-500">{payouts.business_name || payouts.contact_email || "Payout account"}</p>
              </div>
            </div>

            {/* Setup progress */}
            <ol className="flex items-center gap-2" aria-label="Payout setup progress">
              {PAYOUT_STEPS.map((label, i) => {
                const done = i < step;
                const blocked = payouts.status === "restricted" && i === 1;
                return (
                  <li key={label} className="flex flex-1 items-center gap-2">
                    <span
                      className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                        blocked
                          ? "bg-red-500 text-white"
                          : done
                            ? "bg-emerald-500 text-white"
                            : i === step
                              ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                              : "bg-gray-100 text-gray-400 dark:bg-muted",
                      )}
                    >
                      {blocked ? "!" : done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className={cn("text-xs font-medium", done || i === step ? "text-gray-900 dark:text-gray-100" : "text-gray-400")}>{label}</span>
                    {i < PAYOUT_STEPS.length - 1 ? (
                      <span className={cn("h-px flex-1", done ? "bg-emerald-300" : "bg-gray-200 dark:bg-border")} aria-hidden />
                    ) : null}
                  </li>
                );
              })}
            </ol>

            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50/80 p-3.5 text-xs dark:bg-muted/30">
              {[
                ["Business", payouts.business_name],
                ["Email", payouts.contact_email],
                ["Bank account", payouts.account_hint],
                ["Currencies", payouts.currencies?.join(", ")],
              ]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-gray-400">{k}</dt>
                    <dd className="mt-0.5 truncate font-medium text-gray-900 dark:text-gray-100">{v}</dd>
                  </div>
                ))}
            </dl>

            {payouts.status === "restricted" ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>{gatewayName} needs more details before it can pay you out. Finish onboarding to keep selling paid tickets.</span>
              </div>
            ) : null}
            {payouts.is_test_mode ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  This account was connected before {gatewayName} keys were set, so checkout uses a test payment page and no money moves.
                  Once the keys are configured, choose <strong>Update {gatewayName} details</strong> from the ⋯ menu to connect it for real.
                </span>
              </div>
            ) : null}
            {(payouts.status === "pending" || payouts.status === "restricted") && canEdit ? (
              <Button size="sm" className="gap-1.5 text-xs" onClick={() => setSetup(payouts.gateway)}>
                {payouts.status === "restricted" ? `Resolve in ${gatewayName}` : "Continue onboarding"}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </Button>
            ) : null}
            {canEdit ? (
              (() => {
                const other: Gateway = payouts.gateway === "razorpay" ? "stripe" : "razorpay";
                const otherName = other === "razorpay" ? "Razorpay" : "Stripe";
                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4 dark:border-border">
                    <div className="flex items-center gap-3">
                      <GatewayLogo gateway={other} size="sm" />
                      <div>
                        <p className="text-xs font-semibold text-gray-900 dark:text-gray-100">Use {otherName} instead</p>
                        <p className="text-[11px] text-gray-500">
                          {other === "razorpay" ? "India, Indian rupees only." : "Most countries and currencies."} Replaces {gatewayName} for
                          every event in this workspace.
                        </p>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setSetup(other)}>
                      Switch to {otherName}
                    </Button>
                  </div>
                );
              })()
            ) : null}
          </div>
        )}
      </Card>

      <Card icon={ShoppingBag} title="Checkout settings" description="How buyers pay and what they can do afterwards.">
        {settingsSWR.isLoading || !settings ? (
          <SectionLoader />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200/70 p-3.5 dark:border-border">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Coins className="h-3.5 w-3.5" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Currency</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {hasPaidOrders ? "Locked because this event has paid orders." : "All ticket prices for this event use this currency."}
                  </p>
                </div>
              </div>
              <Select value={settings.currency} onValueChange={(v) => saveSetting({ currency: v })} disabled={!canEdit || hasPaidOrders}>
                <SelectTrigger className="h-9 w-28 rounded-lg font-semibold" aria-label="Currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from(new Set([...(payouts?.currencies ?? CURRENCIES), settings.currency])).map((c) => (
                    <SelectItem key={c} value={c} disabled={Boolean(payouts?.currencies && !payouts.currencies.includes(c))}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {payouts?.currencies && !payouts.currencies.includes(settings.currency) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                  {gatewayName} can&apos;t take {settings.currency}. Paid tickets won&apos;t sell until you switch currency.
                </span>
                {canEdit && !hasPaidOrders ? (
                  <Button size="sm" variant="outline" className="h-7 bg-white text-xs" onClick={() => saveSetting({ currency: payouts.currencies![0] })}>
                    Use {payouts.currencies[0]}
                  </Button>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-2.5">
              <ToggleRow
                id="fee-pass"
                icon={Percent}
                label="Buyer pays the platform fee"
                description={
                  settings.fee_mode === "pass"
                    ? "The fee is added to the ticket price at checkout."
                    : "The fee comes out of your share; buyers see the ticket price only."
                }
                checked={settings.fee_mode === "pass"}
                onChange={(v) => saveSetting({ fee_mode: v ? "pass" : "absorb" })}
                disabled={!canEdit}
              />
              <ToggleRow
                id="allow-transfers"
                icon={ArrowLeftRight}
                label="Ticket transfers"
                description="Attendees can hand their ticket to someone else from their ticket page, until they check in."
                checked={settings.allow_transfers}
                onChange={(v) => saveSetting({ allow_transfers: v })}
                disabled={!canEdit}
              />
              <ToggleRow
                id="allow-refund-requests"
                icon={Undo2}
                label="Refund requests"
                description="Holders of paid tickets can ask for a refund. You approve or decline each request."
                checked={settings.allow_refund_requests}
                onChange={(v) => saveSetting({ allow_refund_requests: v })}
                disabled={!canEdit}
              />
            </div>
          </div>
        )}
      </Card>

      {settings ? (
        <TaxSettingsSection settings={settings} payoutName={payouts?.business_name} canEdit={canEdit} onSave={saveSetting} />
      ) : null}

      {summary?.by_type?.length ? (
        <Card icon={BarChart3} title="Sales by ticket type" description="Tickets sold and revenue at list price." className="lg:col-span-2">
          <ul className="space-y-4">
            {(() => {
              const max = Math.max(...summary.by_type.map((r) => r.revenue_cents), 1);
              const maxSold = Math.max(...summary.by_type.map((r) => r.sold), 1);
              return summary.by_type.map((row) => (
                <li key={row.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium text-gray-900 dark:text-gray-100">{row.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-gray-500">
                      {row.sold} sold ·{" "}
                      <span className="font-semibold text-gray-900 dark:text-gray-100">{formatMoney(row.revenue_cents, summary.currency)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-700"
                      style={{ width: `${(max > 1 ? row.revenue_cents / max : row.sold / maxSold) * 100}%` }}
                    />
                  </div>
                </li>
              ));
            })()}
          </ul>
        </Card>
      ) : null}

      <Dialog open={confirmDisconnect} onOpenChange={(o) => !o && setConfirmDisconnect(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Disconnect {gatewayName}?</DialogTitle>
            <DialogDescription>
              Paid tickets and booth packages stop selling on every event in this workspace until you connect a payout account again.
              Past orders and refunds are kept. Free tickets keep working.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDisconnect(false)} disabled={disconnecting}>
              Keep connected
            </Button>
            <Button
              variant="destructive"
              disabled={disconnecting}
              onClick={async () => {
                setDisconnecting(true);
                try {
                  const next = await disconnectPayouts(workspaceId);
                  await payoutsSWR.mutate(next, { revalidate: false });
                  await onChanged();
                  toast.success(`${gatewayName} disconnected`);
                  setConfirmDisconnect(false);
                } catch (err: unknown) {
                  toast.error(errorMessage(err, "Could not disconnect"));
                } finally {
                  setDisconnecting(false);
                }
              }}
            >
              {disconnecting ? "Disconnecting…" : "Disconnect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PayoutSetupDialog
        gateway={setup}
        workspaceId={workspaceId}
        onClose={() => setSetup(null)}
        onDone={async () => {
          setSetup(null);
          await Promise.all([payoutsSWR.mutate(), onChanged()]);
        }}
      />
    </div>
  );
}

function TaxSettingsSection({
  settings,
  payoutName,
  canEdit,
  onSave,
}: {
  settings: HostingSettings;
  payoutName?: string;
  canEdit: boolean;
  onSave: (patch: Partial<Omit<HostingSettings, "updated_at">>) => Promise<void>;
}) {
  const [form, setForm] = useState({
    tax_enabled: settings.tax_enabled,
    tax_name: settings.tax_name || "Tax",
    tax_rate: String(Number(settings.tax_rate || 0) || ""),
    tax_inclusive: settings.tax_inclusive,
    invoice_business_name: settings.invoice_business_name,
    invoice_tax_id: settings.invoice_tax_id,
    invoice_address: settings.invoice_address,
  });
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ ...form, tax_rate: form.tax_rate.trim() || "0" });
    } finally {
      setSaving(false);
    }
  };

  // Receipt preview: a sample 1,000 ticket so the tax line is easy to read.
  const currency = settings.currency || "USD";
  const rate = Number(form.tax_rate) || 0;
  const base = 100000;
  const tax = form.tax_enabled && rate ? (form.tax_inclusive ? Math.round(base - base / (1 + rate / 100)) : Math.round((base * rate) / 100)) : 0;
  const total = form.tax_enabled && !form.tax_inclusive ? base + tax : base;
  const field =
    "h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-300 focus:ring-4 focus:ring-gray-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-border dark:bg-card dark:text-gray-100 dark:focus:ring-muted";

  return (
    <Card icon={Landmark} title="Tax and receipts" description="Tax at checkout and the seller details printed on every receipt." className="lg:col-span-2">
      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_280px]">
        <div className="space-y-3">
          <ToggleRow
            id="tax-enabled"
            icon={Percent}
            label="Charge tax"
            description="For example GST or VAT. It shows as its own line at checkout and on receipts."
            checked={form.tax_enabled}
            onChange={(v) => set("tax_enabled", v)}
            disabled={!canEdit}
          />
          {form.tax_enabled ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="tax-name" className="block text-xs font-semibold text-gray-800 dark:text-gray-200">Tax name</label>
                  <input id="tax-name" className={field} value={form.tax_name} onChange={(e) => set("tax_name", e.target.value)} placeholder="GST" disabled={!canEdit} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="tax-rate" className="block text-xs font-semibold text-gray-800 dark:text-gray-200">Rate</label>
                  <div className="relative">
                    <input
                      id="tax-rate"
                      inputMode="decimal"
                      className={cn(field, "pr-8 tabular-nums")}
                      value={form.tax_rate}
                      onChange={(e) => set("tax_rate", e.target.value.replace(/[^0-9.]/g, ""))}
                      placeholder="18"
                      disabled={!canEdit}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">%</span>
                  </div>
                </div>
              </div>
              <ToggleRow
                id="tax-inclusive"
                icon={ReceiptText}
                label="Prices include tax"
                description={
                  form.tax_inclusive
                    ? "Buyers pay the ticket price; the tax inside it is shown on the receipt."
                    : "Tax is added on top of the ticket price at checkout."
                }
                checked={form.tax_inclusive}
                onChange={(v) => set("tax_inclusive", v)}
                disabled={!canEdit}
              />
            </>
          ) : null}
          <p className="text-[11px] text-gray-400">Changes apply to new orders. Past orders keep the tax they were sold with.</p>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor="invoice-name" className="block text-xs font-semibold text-gray-800 dark:text-gray-200">Seller name on receipts</label>
            <input
              id="invoice-name"
              className={field}
              value={form.invoice_business_name}
              onChange={(e) => set("invoice_business_name", e.target.value)}
              placeholder="Defaults to your payout business name"
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="invoice-tax-id" className="block text-xs font-semibold text-gray-800 dark:text-gray-200">Your tax number</label>
            <input
              id="invoice-tax-id"
              className={cn(field, "font-mono")}
              value={form.invoice_tax_id}
              onChange={(e) => set("invoice_tax_id", e.target.value)}
              placeholder="GSTIN, VAT or EIN"
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="invoice-address" className="block text-xs font-semibold text-gray-800 dark:text-gray-200">Business address</label>
            <textarea
              id="invoice-address"
              rows={3}
              className={cn(field, "h-auto resize-y py-2.5")}
              value={form.invoice_address}
              onChange={(e) => set("invoice_address", e.target.value)}
              disabled={!canEdit}
            />
          </div>
        </div>

        {/* Receipt preview */}
        <div>
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">Receipt preview</p>
          <div className="relative rounded-xl border border-gray-200 bg-white p-4 font-mono text-[11px] text-gray-700 shadow-[0_8px_24px_-14px_rgba(15,23,42,.35)] dark:border-border dark:bg-card dark:text-gray-300">
            <p className="font-sans text-sm font-semibold text-gray-900 dark:text-gray-100">
              {form.invoice_business_name || payoutName || "Your business"}
            </p>
            {form.invoice_address ? <p className="mt-1 whitespace-pre-line text-gray-500">{form.invoice_address}</p> : null}
            {form.invoice_tax_id ? <p className="mt-1 text-gray-500">Tax no. {form.invoice_tax_id}</p> : null}
            <div className="my-3 border-t border-dashed border-gray-200 dark:border-border" />
            <div className="flex justify-between">
              <span>1 × Ticket</span>
              <span>{formatMoney(form.tax_enabled && form.tax_inclusive ? base - tax : base, currency)}</span>
            </div>
            {form.tax_enabled && rate ? (
              <div className="mt-1 flex justify-between text-gray-500">
                <span>
                  {form.tax_name || "Tax"} {rate}%{form.tax_inclusive ? " (incl.)" : ""}
                </span>
                <span>{formatMoney(tax, currency)}</span>
              </div>
            ) : null}
            <div className="my-3 border-t border-dashed border-gray-200 dark:border-border" />
            <div className="flex justify-between font-sans text-sm font-semibold text-gray-900 dark:text-gray-100">
              <span>Total</span>
              <span className="tabular-nums">{formatMoney(total, currency)}</span>
            </div>
            {/* Torn edge */}
            <div
              className="absolute inset-x-0 -bottom-[5px] h-[6px] bg-[radial-gradient(circle_at_5px_0,transparent_4px,#fff_4.5px)] bg-[length:10px_6px] dark:hidden"
              aria-hidden
            />
          </div>
        </div>

        {canEdit ? (
          <div className="flex justify-end lg:col-span-3">
            <Button type="submit" size="sm" disabled={saving} className="gap-1.5">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {saving ? "Saving…" : "Save tax and receipt details"}
            </Button>
          </div>
        ) : null}
      </form>
    </Card>
  );
}

const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

const RAZORPAY_BUSINESS_TYPES = [
  ["individual", "Individual"],
  ["proprietorship", "Proprietorship"],
  ["partnership", "Partnership"],
  ["private_limited", "Private limited"],
  ["public_limited", "Public limited"],
  ["llp", "LLP"],
  ["trust", "Trust"],
  ["society", "Society"],
  ["ngo", "NGO"],
];

function PayoutSetupDialog({
  gateway,
  workspaceId,
  onClose,
  onDone,
}: {
  gateway: Gateway | null;
  workspaceId: string;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setForm(gateway === "razorpay" ? { country: "IN", business_type: "proprietorship" } : {});
    setErrors({});
  }, [gateway]);
  const UPPER = new Set(["pan", "ifsc"]);
  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = UPPER.has(key) ? e.target.value.toUpperCase().replace(/\s/g, "") : e.target.value;
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((er) => (er[key] ? { ...er, [key]: "" } : er));
  };
  const field = (key: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`payout-${key}`}>{label}</Label>
      <Input
        id={`payout-${key}`}
        value={form[key] ?? ""}
        onChange={set(key)}
        aria-invalid={Boolean(errors[key])}
        className={cn(errors[key] && "border-red-400 focus-visible:ring-red-200")}
        {...props}
      />
      {errors[key] ? (
        <p className="text-[11px] font-medium text-red-600">{errors[key]}</p>
      ) : hint ? (
        <p className="text-[11px] text-gray-400">{hint}</p>
      ) : null}
    </div>
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gateway) return;
    setSaving(true);
    setErrors({});
    try {
      const res = await startPayouts(workspaceId, { ...form, gateway, return_url: window.location.href });
      if (res.onboarding_url) {
        window.location.href = res.onboarding_url;
        return;
      }
      toast.success(res.status === "active" ? "Payouts are ready" : "Details sent for verification");
      await onDone();
    } catch (err: unknown) {
      const details = (err as { details?: Record<string, unknown> })?.details;
      const fieldErrors: Record<string, string> = {};
      if (details && typeof details === "object") {
        for (const [k, v] of Object.entries(details)) {
          if (k === "detail" || k === "code") continue;
          fieldErrors[k] = Array.isArray(v) ? String(v[0]) : String(v);
        }
      }
      if (Object.keys(fieldErrors).length) {
        setErrors(fieldErrors);
        toast.error("Check the highlighted fields");
      } else {
        toast.error(errorMessage(err, "Could not set up payouts"));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={gateway !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{gateway === "razorpay" ? "Set up Razorpay payouts" : "Set up Stripe payouts"}</DialogTitle>
            <DialogDescription>
              {gateway === "razorpay"
                ? "We create a Razorpay Route account in your name. Your bank account receives each order's share at capture."
                : "You'll finish verification on Stripe, then come back here."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">{field("business_name", gateway === "razorpay" ? "Legal business name" : "Business name", { required: true })}</div>
            {field("contact_email", "Contact email", { type: "email", required: true })}
            {gateway === "stripe"
              ? field("country", "Country code (e.g. US, GB)", { maxLength: 2 })
              : field("phone", "Mobile number", { required: true, inputMode: "tel", pattern: "[+0-9 ]{10,14}", title: "10-digit Indian mobile number" })}
            {gateway === "razorpay" ? (
              <>
                <div className="space-y-1.5">
                  <Label>Business type</Label>
                  <Select value={form.business_type} onValueChange={(v) => setForm((f) => ({ ...f, business_type: v }))}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RAZORPAY_BUSINESS_TYPES.map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {field("contact_name", "Contact name", { required: true })}
                <div className="sm:col-span-2">{field("street", "Registered address", { required: true })}</div>
                {field("city", "City", { required: true })}
                <div className="space-y-1.5">
                  <Label>State</Label>
                  <Select
                    value={form.state ?? ""}
                    onValueChange={(v) => {
                      setForm((f) => ({ ...f, state: v }));
                      setErrors((er) => ({ ...er, state: "" }));
                    }}
                  >
                    <SelectTrigger aria-invalid={Boolean(errors.state)} className={cn(errors.state && "border-red-400")}>
                      <SelectValue placeholder="Choose state" />
                    </SelectTrigger>
                    <SelectContent className="max-h-72">
                      {INDIAN_STATES.map((st) => (
                        <SelectItem key={st} value={st}>
                          {st}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.state ? <p className="text-[11px] font-medium text-red-600">{errors.state}</p> : null}
                </div>
                {field("postal_code", "PIN code", { required: true, inputMode: "numeric", maxLength: 6, pattern: "[1-9][0-9]{5}", title: "6-digit PIN code" })}
                {field(
                  "pan",
                  "PAN",
                  { required: true, maxLength: 10, pattern: "[A-Z]{5}[0-9]{4}[A-Z]", title: "10 characters, like ABCDE1234F" },
                  "10 characters, like ABCDE1234F",
                )}
                {field("account_number", "Bank account number", { required: true, inputMode: "numeric", pattern: "[0-9]{9,18}", title: "9 to 18 digits" })}
                {field(
                  "ifsc",
                  "IFSC",
                  { required: true, maxLength: 11, pattern: "[A-Z]{4}0[A-Z0-9]{6}", title: "11 characters, like HDFC0001234" },
                  "11 characters, like HDFC0001234",
                )}
                <div className="sm:col-span-2">{field("beneficiary_name", "Account holder name", { required: true })}</div>
              </>
            ) : null}
          </div>
          {gateway === "razorpay" ? (
            <p className="text-xs text-gray-500">Bank and PAN numbers go to Razorpay; we only keep the last four digits.</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Working…" : gateway === "stripe" ? "Continue to Stripe" : "Submit details"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Ticket types ────────────────────────────────────────────────────────────

function TicketTypesSection({
  workspaceId,
  eventId,
  canEdit,
  currency,
  types,
  loading,
  payoutsReady,
  onChanged,
  onSetupPayouts,
}: {
  workspaceId: string;
  eventId: string;
  canEdit: boolean;
  currency: string;
  types?: TicketType[];
  loading: boolean;
  payoutsReady: boolean;
  onChanged: () => Promise<void>;
  onSetupPayouts: () => void;
}) {
  const [editing, setEditing] = useState<TicketType | "new" | null>(null);
  const rows = types ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-xs text-gray-500">
          Once a ticket type is on sale, the public event page shows a ticket picker instead of the registration form.
        </p>
        {canEdit ? (
          <Button size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setEditing("new")}>
            <Plus className="h-3.5 w-3.5" /> Add ticket type
          </Button>
        ) : null}
      </div>
      {!payoutsReady ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:from-amber-500/10 dark:to-card dark:text-amber-200">
          <span className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 shrink-0" aria-hidden />
            Free tickets work now. Set up payouts to sell paid tickets.
          </span>
          <Button size="sm" variant="outline" className="h-8 bg-white text-xs" onClick={onSetupPayouts}>
            Set up payouts
          </Button>
        </div>
      ) : null}
      {loading ? (
        <SectionLoader />
      ) : rows.length === 0 ? (
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setEditing("new")}
          className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white px-6 py-14 text-center transition-colors hover:border-gray-300 hover:bg-gray-50/60 disabled:cursor-default dark:border-border dark:bg-card"
        >
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Ticket className="h-6 w-6" aria-hidden />
          </span>
          <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">Create your first ticket</span>
          <span className="mt-1 max-w-sm text-xs text-gray-500">
            Free or paid, each with its own price, quantity and sales window.
          </span>
        </button>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((t) => (
            <TicketTypeCard
              key={t.id}
              t={t}
              currency={currency}
              canEdit={canEdit}
              onEdit={() => setEditing(t)}
              onToggle={async () => {
                try {
                  await updateTicketType(workspaceId, eventId, t.id, { is_active: !t.is_active });
                  await onChanged();
                } catch (err: unknown) {
                  toast.error(errorMessage(err, "Could not update"));
                }
              }}
              onDelete={async () => {
                try {
                  await deleteTicketType(workspaceId, eventId, t.id);
                  toast.success("Ticket type deleted");
                  await onChanged();
                } catch (err: unknown) {
                  toast.error(errorMessage(err, "Could not delete"));
                }
              }}
            />
          ))}
          {canEdit ? (
            <button
              type="button"
              onClick={() => setEditing("new")}
              className="flex min-h-[200px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 text-gray-500 transition-colors hover:border-gray-300 hover:bg-white hover:text-gray-900 dark:border-border dark:hover:bg-card dark:hover:text-gray-100"
            >
              <Plus className="h-5 w-5" aria-hidden />
              <span className="mt-1.5 text-xs font-semibold">Add ticket type</span>
            </button>
          ) : null}
        </div>
      )}
      <TicketTypeDialog
        value={editing}
        currency={currency}
        onClose={() => setEditing(null)}
        onSave={async (data) => {
          if (editing === "new") await createTicketType(workspaceId, eventId, data);
          else if (editing) await updateTicketType(workspaceId, eventId, editing.id, data);
          toast.success("Ticket type saved");
          await onChanged();
        }}
      />
    </div>
  );
}

const ON_SALE_TONE: Record<TicketType["on_sale"], { pill: string; dot: string; stub: string }> = {
  on_sale: { pill: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500", stub: "from-emerald-500 to-teal-500" },
  not_started: { pill: "bg-sky-50 text-sky-700", dot: "bg-sky-500", stub: "from-sky-500 to-indigo-500" },
  ended: { pill: "bg-gray-100 text-gray-600", dot: "bg-gray-400", stub: "from-gray-400 to-gray-500" },
  sold_out: { pill: "bg-rose-50 text-rose-700", dot: "bg-rose-500", stub: "from-rose-500 to-orange-500" },
  inactive: { pill: "bg-gray-100 text-gray-500", dot: "bg-gray-300", stub: "from-gray-300 to-gray-400" },
};

function shortDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** A ticket type drawn as a ticket: price stub on the left, details and sales on the right. */
function TicketTypeCard({
  t,
  currency,
  canEdit,
  onEdit,
  onToggle,
  onDelete,
}: {
  t: TicketType;
  currency: string;
  canEdit: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const tone = ON_SALE_TONE[t.on_sale];
  const pct = t.quantity ? Math.min(100, Math.round((t.sold / t.quantity) * 100)) : 0;
  const window = [shortDate(t.sales_start), shortDate(t.sales_end)];
  return (
    <div className="group relative flex overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] transition-all hover:-translate-y-0.5 hover:shadow-lg dark:border-border dark:bg-card">
      {/* Price stub */}
      <div className={cn("relative flex w-[88px] shrink-0 flex-col items-center justify-center bg-gradient-to-b px-2 text-white", tone.stub)}>
        <Ticket className="mb-1.5 h-4 w-4 opacity-80" aria-hidden />
        <span className="text-center text-[15px] font-bold leading-tight tabular-nums [overflow-wrap:anywhere]">
          {t.price_cents ? formatMoney(t.price_cents, currency) : "Free"}
        </span>
        {/* Perforation */}
        <span className="absolute -right-[7px] -top-[7px] h-3.5 w-3.5 rounded-full bg-gray-50 dark:bg-background" aria-hidden />
        <span className="absolute -bottom-[7px] -right-[7px] h-3.5 w-3.5 rounded-full bg-gray-50 dark:bg-background" aria-hidden />
        <span className="absolute inset-y-3 right-0 border-r-2 border-dotted border-white/50" aria-hidden />
      </div>

      <div className="flex min-w-0 flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{t.name}</p>
            <p className="mt-0.5 line-clamp-2 text-xs text-gray-500">
              {t.description || `${t.min_per_order}–${t.max_per_order} per order`}
            </p>
          </div>
          {canEdit ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="-mr-1.5 -mt-1 h-7 w-7 shrink-0" aria-label={`Actions for ${t.name}`}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onEdit}>
                  <Pencil className="mr-2 h-4 w-4" /> Edit
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onToggle}>
                  <Ticket className="mr-2 h-4 w-4" /> {t.is_active ? "Stop selling" : "Start selling"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={onDelete}>
                  <Trash2 className="mr-2 h-4 w-4" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold", tone.pill)}>
            <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} aria-hidden />
            {ON_SALE_LABELS[t.on_sale]}
          </span>
          {t.is_hidden ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10.5px] font-medium text-gray-600 dark:bg-muted dark:text-gray-300">
              <EyeOff className="h-3 w-3" aria-hidden /> Hidden
            </span>
          ) : null}
          {window[0] || window[1] ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10.5px] font-medium text-gray-600 dark:bg-muted dark:text-gray-300">
              <CalendarClock className="h-3 w-3" aria-hidden />
              {window[0] || "Now"} – {window[1] || "event"}
            </span>
          ) : null}
        </div>

        <div className="mt-auto pt-4">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-gray-500">Sold</span>
            <span className="tabular-nums text-gray-500">
              <span className="font-semibold text-gray-900 dark:text-gray-100">{t.sold}</span>
              {t.quantity != null ? ` / ${t.quantity}` : " · no limit"}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
            <div
              className={cn("h-full rounded-full bg-gradient-to-r transition-[width] duration-700", tone.stub)}
              style={{ width: `${t.quantity ? pct : t.sold ? 100 : 0}%`, opacity: t.quantity ? 1 : 0.35 }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function TicketTypeDialog({
  value,
  currency,
  onClose,
  onSave,
}: {
  value: TicketType | "new" | null;
  currency: string;
  onClose: () => void;
  onSave: (data: TicketTypeInput) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("");
  const [minPer, setMinPer] = useState("1");
  const [maxPer, setMaxPer] = useState("10");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [hidden, setHidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const locked = value !== "new" && value !== null && value.sold > 0;

  useEffect(() => {
    if (value === null) return;
    const t = value === "new" ? null : value;
    setName(t?.name ?? "");
    setDescription(t?.description ?? "");
    setPrice(t ? (t.price_cents ? toMajor(t.price_cents, currency) : "") : "");
    setQuantity(t?.quantity != null ? String(t.quantity) : "");
    setMinPer(String(t?.min_per_order ?? 1));
    setMaxPer(String(t?.max_per_order ?? 10));
    setStart(toLocalInput(t?.sales_start ?? null));
    setEnd(toLocalInput(t?.sales_end ?? null));
    setHidden(Boolean(t?.is_hidden));
  }, [value, currency]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseMoney(price, currency);
    if (!name.trim()) return toast.error("Enter a name");
    if (cents === null) return toast.error("Enter a valid price");
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        description,
        ...(locked ? {} : { price_cents: cents }),
        quantity: quantity.trim() ? Number(quantity) : null,
        min_per_order: Number(minPer) || 1,
        max_per_order: Number(maxPer) || 10,
        sales_start: fromLocalInput(start),
        sales_end: fromLocalInput(end),
        is_hidden: hidden,
      });
      onClose();
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={value !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{value === "new" ? "Add ticket type" : "Edit ticket type"}</DialogTitle>
            <DialogDescription>Leave the price empty for a free ticket.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tt-name">Name</Label>
              <Input id="tt-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Early bird" autoFocus />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tt-desc">Description</Label>
              <Textarea id="tt-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tt-price">Price ({currency})</Label>
              <Input id="tt-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Free" disabled={locked} />
              {locked ? <p className="text-[11px] text-gray-500">Price is locked once tickets are sold.</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tt-qty">Quantity</Label>
              <Input id="tt-qty" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} placeholder="No limit" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tt-min">Min per order</Label>
              <Input id="tt-min" inputMode="numeric" value={minPer} onChange={(e) => setMinPer(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tt-max">Max per order</Label>
              <Input id="tt-max" inputMode="numeric" value={maxPer} onChange={(e) => setMaxPer(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tt-start">Sales start</Label>
              <Input id="tt-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tt-end">Sales end</Label>
              <Input id="tt-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
            <div className="flex items-center justify-between gap-4 sm:col-span-2">
              <div>
                <Label htmlFor="tt-hidden">Hidden</Label>
                <p className="text-xs text-gray-500">Not shown on the event page.</p>
              </div>
              <Switch id="tt-hidden" checked={hidden} onCheckedChange={setHidden} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Promo codes ─────────────────────────────────────────────────────────────

function PromoCodesSection({
  workspaceId,
  eventId,
  canEdit,
  currency,
  types,
}: {
  workspaceId: string;
  eventId: string;
  canEdit: boolean;
  currency: string;
  types: TicketType[];
}) {
  const promoSWR = useSWR(["promo-codes", eventId], () => listPromoCodes(workspaceId, eventId));
  const [open, setOpen] = useState(false);
  const rows = promoSWR.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        {canEdit ? (
          <Button size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Add promo code
          </Button>
        ) : null}
      </div>
      {promoSWR.isLoading ? (
        <SectionLoader />
      ) : rows.length === 0 ? (
        <EventTabEmptyState title="No promo codes" description="Give a percentage or fixed amount off, optionally for certain tickets only." />
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50/80 text-xs font-semibold text-gray-500">
              <tr>
                <th className="px-3 py-3">Code</th>
                <th className="px-3 py-3">Discount</th>
                <th className="px-3 py-3">Used</th>
                <th className="px-3 py-3">Valid until</th>
                <th className="px-3 py-3">Status</th>
                {canEdit ? <th className="w-12 px-3 py-3" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-3 font-mono text-xs font-semibold text-gray-900">{p.code}</td>
                  <td className="px-3 py-3 text-gray-700">
                    {p.percent_off ? `${p.percent_off}% off` : `${formatMoney(p.amount_off_cents ?? 0, currency)} off`}
                    {p.ticket_type_ids.length ? <span className="block text-[11px] text-gray-400">Some tickets only</span> : null}
                  </td>
                  <td className="px-3 py-3 tabular-nums text-gray-700">
                    {p.times_used}
                    {p.max_uses != null ? ` / ${p.max_uses}` : ""}
                  </td>
                  <td className="px-3 py-3 text-xs text-gray-500">{p.valid_until ? new Date(p.valid_until).toLocaleString() : "—"}</td>
                  <td className="px-3 py-3">
                    <Pill tone={p.is_active ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-gray-100 text-gray-600 ring-gray-200"}>
                      {p.is_active ? "Active" : "Off"}
                    </Pill>
                  </td>
                  {canEdit ? (
                    <td className="px-3 py-3 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${p.code}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={async () => {
                              await updatePromoCode(workspaceId, eventId, p.id, { is_active: !p.is_active });
                              await promoSWR.mutate();
                            }}
                          >
                            {p.is_active ? "Turn off" : "Turn on"}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-red-600 focus:text-red-600"
                            onClick={async () => {
                              await deletePromoCode(workspaceId, eventId, p.id);
                              await promoSWR.mutate();
                            }}
                          >
                            <Trash2 className="mr-2 h-4 w-4" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PromoDialog
        open={open}
        currency={currency}
        types={types}
        onClose={() => setOpen(false)}
        onSave={async (data) => {
          await createPromoCode(workspaceId, eventId, data);
          toast.success("Promo code added");
          await promoSWR.mutate();
        }}
      />
    </div>
  );
}

function PromoDialog({
  open,
  currency,
  types,
  onClose,
  onSave,
}: {
  open: boolean;
  currency: string;
  types: TicketType[];
  onClose: () => void;
  onSave: (data: Partial<PromoCode>) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [until, setUntil] = useState("");
  const [only, setOnly] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setCode("");
      setKind("percent");
      setValue("");
      setMaxUses("");
      setUntil("");
      setOnly([]);
    }
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = kind === "amount" ? parseMoney(value, currency) : null;
    setSaving(true);
    try {
      await onSave({
        code: code.trim(),
        percent_off: kind === "percent" ? Number(value) || null : null,
        amount_off_cents: kind === "amount" ? amount : null,
        max_uses: maxUses ? Number(maxUses) : null,
        valid_until: fromLocalInput(until),
        ticket_type_ids: only,
      });
      onClose();
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add promo code</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="pc-code">Code</Label>
            <Input id="pc-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="EARLYBIRD" className="font-mono" autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Discount type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as "percent" | "amount")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percent">Percent off</SelectItem>
                  <SelectItem value="amount">Amount off ({currency})</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-value">{kind === "percent" ? "Percent" : "Amount"}</Label>
              <Input id="pc-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-max">Max uses</Label>
              <Input id="pc-max" inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ""))} placeholder="No limit" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-until">Valid until</Label>
              <Input id="pc-until" type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
            </div>
          </div>
          {types.length ? (
            <div className="space-y-2">
              <Label>Applies to</Label>
              <p className="text-xs text-gray-500">Leave all unticked for every ticket type.</p>
              {types.map((t) => (
                <label key={t.id} className="flex items-center gap-2 text-sm text-gray-700">
                  <Checkbox
                    checked={only.includes(t.id)}
                    onCheckedChange={(v) => setOnly((ids) => (v ? [...ids, t.id] : ids.filter((id) => id !== t.id)))}
                  />
                  {t.name}
                </label>
              ))}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !code.trim() || !value}>
              {saving ? "Saving…" : "Add code"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Orders ──────────────────────────────────────────────────────────────────

function OrdersSection({
  workspaceId,
  eventId,
  canEdit,
  onChanged,
}: {
  workspaceId: string;
  eventId: string;
  canEdit: boolean;
  onChanged: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("all");
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => setPage(1), [debounced, status, kind]);

  const params = useMemo(
    () => ({
      q: debounced || undefined,
      status: status === "all" ? undefined : status,
      kind: kind === "all" ? undefined : kind,
      page,
      page_size: pageSize,
    }),
    [debounced, status, kind, page, pageSize],
  );
  const ordersSWR = useSWR(["event-orders", eventId, params], () => listOrders(workspaceId, eventId, params));
  const rows = ordersSWR.data?.results ?? [];
  const total = ordersSWR.data?.count ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search order number, name or email…" aria-label="Search orders" className="h-9 bg-white pl-9 text-xs" />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-9 w-[170px] bg-white text-xs" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All orders</SelectItem>
            {Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="h-9 w-[150px] bg-white text-xs" aria-label="Filter by type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tickets and booths</SelectItem>
            <SelectItem value="tickets">Tickets</SelectItem>
            <SelectItem value="booth">Booths</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {ordersSWR.isLoading ? (
        <SectionLoader />
      ) : rows.length === 0 ? (
        <EventTabEmptyState title={debounced || status !== "all" ? "No orders match" : "No orders yet"} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50/80 text-xs font-semibold text-gray-500">
                <tr>
                  <th className="px-3 py-3">Order</th>
                  <th className="px-3 py-3">Buyer</th>
                  <th className="px-3 py-3">Items</th>
                  <th className="px-3 py-3">Total</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((o) => (
                  <tr key={o.id} onClick={() => setOpenId(o.id)} className="cursor-pointer transition-colors hover:bg-gray-50/80">
                    <td className="px-3 py-3 font-mono text-xs font-semibold text-gray-900">
                      {o.number}
                      {o.provider === "external" ? (
                        <span className="mt-0.5 block font-sans text-[11px] font-normal text-gray-500">Paid on your site</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3">
                      <span className="block text-gray-900">{`${o.buyer_first_name} ${o.buyer_last_name}`.trim()}</span>
                      <span className="block text-xs text-gray-500">{o.buyer_email}</span>
                    </td>
                    <td className="px-3 py-3 text-xs text-gray-700">
                      {o.kind === "booth" ? <Pill tone="bg-sky-50 text-sky-700 ring-sky-200">Booth</Pill> : null}{" "}
                      {o.kind === "booth" && o.booth_details?.company_name ? `${o.booth_details.company_name} · ` : ""}
                      {o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-gray-900">{o.total_cents ? formatMoney(o.total_cents, o.currency) : "Free"}</td>
                    <td className="px-3 py-3">
                      <Pill tone={orderStatusTone(o.status)}>{ORDER_STATUS_LABELS[o.status]}</Pill>
                    </td>
                    <td className="px-3 py-3 text-xs text-gray-500">{new Date(o.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > PAGE_SIZE_OPTIONS[0] ? (
            <TableListPagination
              className="border-t border-gray-100 px-3 py-2"
              rangeStart={(page - 1) * pageSize + 1}
              rangeEnd={Math.min(page * pageSize, total)}
              totalCount={total}
              itemLabel="orders"
              onPrevPage={() => setPage((p) => Math.max(1, p - 1))}
              onNextPage={() => setPage((p) => p + 1)}
              prevDisabled={page <= 1}
              nextDisabled={page * pageSize >= total}
              loading={ordersSWR.isValidating}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          ) : null}
        </div>
      )}
      <OrderSheet
        orderId={openId}
        workspaceId={workspaceId}
        eventId={eventId}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        onChanged={async () => {
          await Promise.all([ordersSWR.mutate(), onChanged()]);
        }}
      />
    </div>
  );
}

function OrderSheet({
  orderId,
  workspaceId,
  eventId,
  canEdit,
  onClose,
  onChanged,
}: {
  orderId: string | null;
  workspaceId: string;
  eventId: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const orderSWR = useSWR(orderId ? ["event-order", orderId] : null, () => getOrder(workspaceId, eventId, orderId!));
  const [refunding, setRefunding] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const order: Order | undefined = orderSWR.data;
  const refundable = order ? order.total_cents - order.refunded_cents : 0;
  const [ticketBusy, setTicketBusy] = useState<string | null>(null);

  const doTicketRefund = async (ticketId: string) => {
    if (!order) return;
    setTicketBusy(ticketId);
    try {
      await refundTicket(workspaceId, eventId, order.id, ticketId);
      toast.success("Ticket refunded and cancelled");
      await Promise.all([orderSWR.mutate(), onChanged()]);
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Refund failed"));
    } finally {
      setTicketBusy(null);
    }
  };

  useEffect(() => {
    setRefunding(false);
    setAmount("");
  }, [orderId]);

  const doRefund = async (full: boolean) => {
    if (!order) return;
    const cents = full ? undefined : parseMoney(amount, order.currency);
    if (!full && (cents === null || !cents)) return toast.error("Enter an amount to refund");
    setBusy(true);
    try {
      await refundOrder(workspaceId, eventId, order.id, cents ?? undefined);
      toast.success("Refund issued");
      setRefunding(false);
      await Promise.all([orderSWR.mutate(), onChanged()]);
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Refund failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={Boolean(orderId)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {!order ? (
          <SectionLoader />
        ) : (
          <div className="space-y-6 pb-6">
            <SheetHeader className="text-left">
              <div className="flex items-center gap-2">
                <SheetTitle className="font-mono">{order.number}</SheetTitle>
                <Pill tone={orderStatusTone(order.status)}>{ORDER_STATUS_LABELS[order.status]}</Pill>
              </div>
              <SheetDescription>
                {`${order.buyer_first_name} ${order.buyer_last_name}`.trim()} · {order.buyer_email}
              </SheetDescription>
              {order.provider === "external" ? (
                <p className="text-xs text-gray-500">
                  Paid on your site · your order {order.external_order_id}
                  {order.external_payment?.payment_id ? ` · payment ${order.external_payment.payment_id}` : ""}
                </p>
              ) : null}
            </SheetHeader>

            {order.kind === "booth" ? (
              <div className="space-y-1 rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2 text-sm">
                <p className="font-semibold text-gray-900">{order.booth_details?.company_name || "Exhibitor booth"}</p>
                <p className="text-xs text-gray-600">
                  {order.booth_package_name || "Booth package"}
                  {order.booth_details?.website ? ` · ${order.booth_details.website}` : ""}
                </p>
                {order.exhibitor_id ? (
                  <p className="text-xs text-gray-500">Added to Exhibitors; the buyer was invited to the exhibitor portal as booth admin.</p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5 text-sm">
              {order.items.map((i) => (
                <div key={i.ticket_type_id || i.booth_package_id || i.name} className="flex justify-between">
                  <span className="text-gray-700">
                    {i.quantity} × {i.name}
                  </span>
                  <span className="tabular-nums text-gray-900">{formatMoney(i.unit_price_cents * i.quantity, order.currency)}</span>
                </div>
              ))}
              {order.discount_cents ? (
                <div className="flex justify-between text-gray-600">
                  <span>Discount{order.promo_code ? ` (${order.promo_code})` : ""}</span>
                  <span className="tabular-nums">−{formatMoney(order.discount_cents, order.currency)}</span>
                </div>
              ) : null}
              {order.tax_cents ? (
                <div className="flex justify-between text-gray-600">
                  <span>
                    {order.tax_name || "Tax"} {Number(order.tax_rate)}%{order.tax_inclusive ? " (included)" : ""}
                  </span>
                  <span className="tabular-nums">{formatMoney(order.tax_cents, order.currency)}</span>
                </div>
              ) : null}
              {order.fee_mode === "pass" && order.platform_fee_cents ? (
                <div className="flex justify-between text-gray-600">
                  <span>Booking fee</span>
                  <span className="tabular-nums">{formatMoney(order.platform_fee_cents, order.currency)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-gray-100 pt-1.5 font-semibold text-gray-900">
                <span>Total paid</span>
                <span className="tabular-nums">{formatMoney(order.total_cents, order.currency)}</span>
              </div>
              <div className="flex justify-between text-xs text-gray-500">
                <span>Your share</span>
                <span className="tabular-nums">{formatMoney(order.organizer_amount_cents, order.currency)}</span>
              </div>
              {order.refunded_cents ? (
                <div className="flex justify-between text-xs text-violet-700">
                  <span>Refunded</span>
                  <span className="tabular-nums">{formatMoney(order.refunded_cents, order.currency)}</span>
                </div>
              ) : null}
            </div>

            {order.invoice_number || order.billing?.company || order.receipt_url ? (
              <div className="space-y-1.5 text-sm">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Receipt</h4>
                <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-xs">
                  {order.invoice_number ? (
                    <>
                      <dt className="text-gray-500">Number</dt>
                      <dd className="col-span-2 font-mono text-gray-900">{order.invoice_number}</dd>
                    </>
                  ) : null}
                  {order.billing?.company ? (
                    <>
                      <dt className="text-gray-500">Bill to</dt>
                      <dd className="col-span-2 text-gray-900">{order.billing.company}</dd>
                    </>
                  ) : null}
                  {order.billing?.tax_id ? (
                    <>
                      <dt className="text-gray-500">Buyer tax no.</dt>
                      <dd className="col-span-2 text-gray-900">{order.billing.tax_id}</dd>
                    </>
                  ) : null}
                  {order.billing?.address ? (
                    <>
                      <dt className="text-gray-500">Address</dt>
                      <dd className="col-span-2 whitespace-pre-line text-gray-900">{order.billing.address}</dd>
                    </>
                  ) : null}
                </dl>
                {order.receipt_url ? (
                  <a
                    href={order.receipt_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    View receipt <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            ) : null}

            {order.tickets?.length ? (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Tickets</h4>
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {order.tickets.map((t) => (
                    <li key={t.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-gray-900">{t.name}</p>
                        <p className="truncate text-xs text-gray-500">
                          {t.ticket_type} · <span className="font-mono">{t.ticket_code}</span>
                        </p>
                        {t.transfer_history?.length ? (
                          <p className="flex items-center gap-1 truncate text-[11px] text-gray-400">
                            <ArrowLeftRight className="h-3 w-3" /> Transferred from {t.transfer_history[t.transfer_history.length - 1].name}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-[11px] capitalize text-gray-500">{t.status.replace("_", " ")}</span>
                      {canEdit && t.status !== "cancelled" && t.refund_amount_cents > 0 && order.tickets!.length > 1 ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Actions for ${t.name}`} disabled={ticketBusy === t.id}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => doTicketRefund(t.id)}>
                              Refund this ticket ({formatMoney(t.refund_amount_cents, order.currency)})
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {canEdit && refundable > 0 && (order.status === "paid" || order.status === "partially_refunded") ? (
              refunding ? (
                <div className="space-y-3 rounded-lg border border-gray-200 p-3">
                  <p className="text-sm font-semibold text-gray-900">Refund</p>
                  <p className="text-xs text-gray-500">
                    {order.provider === "external"
                      ? `This order was paid on your site, so no money moves here: refund the buyer there. Recording up to ${formatMoney(refundable, order.currency)} here; a full refund cancels all tickets in this order and frees their seats.`
                      : `Up to ${formatMoney(refundable, order.currency)}. A full refund cancels all tickets in this order and frees their seats.`}
                  </p>
                  <div className="flex gap-2">
                    <Input inputMode="decimal" placeholder={`Amount (${order.currency})`} value={amount} onChange={(e) => setAmount(e.target.value)} />
                    <Button variant="outline" disabled={busy} onClick={() => doRefund(false)}>
                      Refund amount
                    </Button>
                  </div>
                  <div className="flex justify-between">
                    <Button variant="ghost" size="sm" onClick={() => setRefunding(false)}>
                      Cancel
                    </Button>
                    <Button variant="destructive" size="sm" disabled={busy} onClick={() => doRefund(true)}>
                      Refund in full
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setRefunding(true)}>
                  Issue refund
                </Button>
              )
            ) : null}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ── Refund requests ─────────────────────────────────────────────────────────

const REQUEST_STATUS: Record<RefundRequest["status"], { label: string; tone: string }> = {
  pending: { label: "Waiting for you", tone: "bg-amber-50 text-amber-700 ring-amber-200" },
  approved: { label: "Refunded", tone: "bg-violet-50 text-violet-700 ring-violet-200" },
  declined: { label: "Declined", tone: "bg-gray-100 text-gray-600 ring-gray-200" },
};

function RefundRequestsSection({
  workspaceId,
  eventId,
  canEdit,
  onChanged,
}: {
  workspaceId: string;
  eventId: string;
  canEdit: boolean;
  onChanged: () => Promise<void>;
}) {
  const [filter, setFilter] = useState("pending");
  const requestsSWR = useSWR(["refund-requests", eventId, filter], () =>
    listRefundRequests(workspaceId, eventId, filter === "all" ? undefined : filter),
  );
  const [deciding, setDeciding] = useState<{ request: RefundRequest; decision: "approve" | "decline" } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = requestsSWR.data ?? [];

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      await decideRefundRequest(workspaceId, eventId, deciding.request.id, deciding.decision, note);
      toast.success(deciding.decision === "approve" ? "Refunded and ticket cancelled" : "Request declined");
      setDeciding(null);
      setNote("");
      await Promise.all([requestsSWR.mutate(), onChanged()]);
    } catch (err: unknown) {
      toast.error(errorMessage(err, "Could not update the request"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500">
          Attendees ask from their ticket page. Approving refunds that ticket&apos;s share of the order and cancels it; the
          attendee is emailed either way.
        </p>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="h-9 w-[160px] bg-white text-xs" aria-label="Filter requests">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">Waiting for you</SelectItem>
            <SelectItem value="approved">Refunded</SelectItem>
            <SelectItem value="declined">Declined</SelectItem>
            <SelectItem value="all">All requests</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {requestsSWR.isLoading ? (
        <SectionLoader />
      ) : rows.length === 0 ? (
        <EventTabEmptyState
          title={filter === "pending" ? "No refund requests waiting" : "No refund requests"}
          description="Turn refund requests on or off in Overview."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50/80 text-xs font-semibold text-gray-500">
                <tr>
                  <th className="px-3 py-3">Attendee</th>
                  <th className="px-3 py-3">Reason</th>
                  <th className="px-3 py-3">Amount</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Asked</th>
                  {canEdit ? <th className="px-3 py-3" /> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-3">
                      <span className="block text-gray-900">{r.holder_name}</span>
                      <span className="block text-xs text-gray-500">
                        {r.ticket_type} · <span className="font-mono">{r.order_number}</span>
                      </span>
                    </td>
                    <td className="max-w-[280px] px-3 py-3 text-xs text-gray-700">
                      {r.reason || <span className="text-gray-400">No reason given</span>}
                      {r.decision_note ? <span className="mt-1 block text-gray-400">Your note: {r.decision_note}</span> : null}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-gray-900">{formatMoney(r.estimated_amount_cents, r.currency)}</td>
                    <td className="px-3 py-3">
                      <Pill tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Pill>
                    </td>
                    <td className="px-3 py-3 text-xs text-gray-500">{new Date(r.created_at).toLocaleDateString()}</td>
                    {canEdit ? (
                      <td className="px-3 py-3 text-right">
                        {r.status === "pending" ? (
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setDeciding({ request: r, decision: "decline" })}>
                              Decline
                            </Button>
                            <Button size="sm" className="h-8 text-xs" onClick={() => setDeciding({ request: r, decision: "approve" })}>
                              Refund
                            </Button>
                          </div>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Dialog open={deciding !== null} onOpenChange={(o) => !o && setDeciding(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{deciding?.decision === "approve" ? "Refund this ticket?" : "Decline this request?"}</DialogTitle>
            <DialogDescription>
              {deciding?.decision === "approve"
                ? `${deciding.request.holder_name} gets ${formatMoney(deciding.request.estimated_amount_cents, deciding.request.currency)} back and their ticket is cancelled. This can't be undone.`
                : "The ticket stays valid. The attendee is emailed your answer."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="refund-note">Note to the attendee (optional)</Label>
            <Textarea id="refund-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeciding(null)}>
              Cancel
            </Button>
            <Button variant={deciding?.decision === "approve" ? "destructive" : "default"} disabled={busy} onClick={decide}>
              {busy ? "Working…" : deciding?.decision === "approve" ? "Refund and cancel ticket" : "Decline request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
