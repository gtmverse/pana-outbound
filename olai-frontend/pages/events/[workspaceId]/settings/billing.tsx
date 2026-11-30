import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { useRouter } from "next/router";
import {
  CreditCard,
  ExternalLink,
  Layers,
  ScanLine,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import toast from "react-hot-toast";
import { workspacePath } from "@/lib/workspacePath";
import { planLabelFromBilling } from "@/lib/pricingPlans";
import { cn } from "@/lib/utils";

type BillingPlan = {
  lookup_key: string;
  price_id?: string;
  label: string;
  trial_days: number;
};

type CreditBalance = {
  balance?: string | number;
  plan_balance?: string | number;
  purchased_balance?: string | number;
};

type UsageLimit = { used: number; limit: number | null };

type BillingSummary = {
  stripe_configured: boolean;
  plans: BillingPlan[];
  default_lookup_key: string;
  default_price_id?: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  billing_price_id: string;
  billing_currency?: string;
  subscription_status: string;
  subscription_trial_end: string | null;
  subscription_current_period_end: string | null;
  cancel_at_period_end?: boolean;
  has_active_subscription: boolean;
  can_manage_billing: boolean;
  plan_tier?: string;
  plan_segment?: string;
  individual_requires_subscription?: boolean;
  credits?: CreditBalance;
  usage?: {
    seats?: (UsageLimit & { pending_invites?: number }) | null;
    /** Olai plans only: business card scans this month vs the plan quota. */
    card_scans?: UsageLimit | null;
  } | null;
  entitlements?: {
    plan_tier?: string | null;
    label?: string | null;
    features?: {
      /** false | 'credits' | 'unlimited' */
      badge_scanning?: string | boolean | null;
    } | null;
    limits?: { ai_credits_month?: number | null };
  } | null;
};

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function daysUntil(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const diff = d.getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86400000));
}

function toNumber(raw: string | number | null | undefined) {
  if (raw == null || raw === "") return 0;
  const n = Number(raw);
  return Number.isNaN(n) ? 0 : n;
}

function formatCount(n: number) {
  return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

/** Card scan quotas reset on the 1st of each UTC month. */
function nextMonthStart() {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  ).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function statusBadgeClass(status: string) {
  const s = status.toLowerCase();
  if (s === "in_trial" || s === "trialing")
    return "bg-sky-50 text-sky-700 ring-sky-200/80";
  if (s === "active") return "bg-emerald-50 text-emerald-700 ring-emerald-200/80";
  if (s === "past_due") return "bg-amber-50 text-amber-800 ring-amber-200/80";
  if (s === "non_renewing") return "bg-amber-50 text-amber-800 ring-amber-200/80";
  return "bg-gray-100 text-gray-700 ring-gray-200/80";
}

function statusLabel(status: string) {
  const s = status.toLowerCase();
  if (s === "in_trial" || s === "trialing") return "Trial";
  if (s === "active") return "Active";
  if (s === "past_due") return "Past due";
  if (s === "canceled" || s === "cancelled") return "Canceled";
  if (s === "non_renewing") return "Non-renewing";
  if (s === "paused") return "Paused";
  if (s === "future") return "Scheduled";
  if (!s) return "Not subscribed";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Bar fill for a meter: `ratio` is 0–1; `tone` picks the color. */
function MeterBar({
  ratio,
  tone,
}: {
  ratio: number;
  tone: "primary" | "warning" | "danger";
}) {
  return (
    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
      <div
        className={cn(
          "h-full rounded-full transition-[width]",
          tone === "danger"
            ? "bg-red-500"
            : tone === "warning"
              ? "bg-amber-500"
              : "bg-primary",
        )}
        style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
      />
    </div>
  );
}

function UsageCard({
  icon: Icon,
  label,
  value,
  suffix,
  meter,
  caption,
  note,
  action,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  suffix?: string;
  meter?: ReactNode;
  caption?: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-600">
          <Icon className="h-4 w-4 text-gray-400" strokeWidth={1.75} />
          {label}
        </div>
        {action}
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-gray-900">
        {value}
        {suffix ? (
          <span className="ml-1 text-sm font-normal text-gray-500">
            {suffix}
          </span>
        ) : null}
      </p>
      {meter}
      {caption ? (
        <p className="mt-2 text-xs text-gray-500">{caption}</p>
      ) : null}
      {note ? (
        <div className="mt-auto pt-4">
          <p className="border-t border-gray-100 pt-3 text-xs text-gray-500">
            {note}
          </p>
        </div>
      ) : null}
    </div>
  );
}

export default function BillingPage() {
  const router = useRouter();
  const rawWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawWs === "string" ? rawWs : Array.isArray(rawWs) ? rawWs[0] : undefined;

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;

  const billingKey = workspaceId ? ["workspace-billing", workspaceId] : null;
  const {
    data: billing,
    error: billingError,
    mutate: mutateBilling,
    isLoading: billingLoading,
  } = useSWR<BillingSummary>(
    billingKey,
    () => apiClient.getWorkspaceBilling(workspaceId as string),
  );

  const [portalLoading, setPortalLoading] = useState(false);

  const subscriptionStatus = (billing?.subscription_status || "").toLowerCase();
  const isInTrial =
    subscriptionStatus === "in_trial" || subscriptionStatus === "trialing";
  const trialDaysLeft = daysUntil(billing?.subscription_trial_end);
  const planName = planLabelFromBilling(billing, "Free");
  const monthlyCredits = billing?.entitlements?.limits?.ai_credits_month;
  const hasPortalCustomer = Boolean(
    billing?.stripe_customer_id || billing?.stripe_subscription_id,
  );

  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    const q = router.query.checkout;
    const v = typeof q === "string" ? q : Array.isArray(q) ? q[0] : undefined;
    if (v === "success") {
      toast.success(
        "Checkout completed. Subscription may take a moment to sync.",
      );
      void mutateBilling();
      void router.replace(
        workspacePath(workspaceId, "/settings/billing"),
        undefined,
        { shallow: true },
      );
    } else if (v === "cancelled") {
      toast("Checkout cancelled.");
      void router.replace(
        workspacePath(workspaceId, "/settings/billing"),
        undefined,
        { shallow: true },
      );
    }
  }, [
    router,
    router.isReady,
    router.query.checkout,
    workspaceId,
    mutateBilling,
  ]);

  async function openPortal() {
    if (!workspaceId) return;
    setPortalLoading(true);
    try {
      const res = (await apiClient.createWorkspaceBillingPortal(workspaceId)) as {
        portal_url?: string;
      };
      const url = res?.portal_url;
      if (typeof url === "string" && url) {
        window.location.href = url;
        return;
      }
      toast.error("No portal URL returned.");
    } catch (e) {
      const msg =
        typeof e === "object" && e && "message" in e
          ? String((e as Error).message)
          : "Could not open billing portal.";
      toast.error(msg);
    } finally {
      setPortalLoading(false);
    }
  }

  const canManage =
    billing?.can_manage_billing && billing?.stripe_configured;
  const showPortal = Boolean(canManage && hasPortalCustomer);

  const planSubtitle = isInTrial
    ? trialDaysLeft != null
      ? `${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left on trial`
      : "Trial in progress"
    : billing?.has_active_subscription
      ? billing.cancel_at_period_end
        ? `Cancels on ${formatDate(billing.subscription_current_period_end)}`
        : `Renews on ${formatDate(billing.subscription_current_period_end)}`
      : "No active subscription";

  if (!workspaceId) {
    return (
      <SettingsLayout activeSection="/settings/billing">
        <div className="flex min-h-[50vh] items-center justify-center px-8">
          <SectionLoader />
        </div>
      </SettingsLayout>
    );
  }

  // --- Usage cards ---------------------------------------------------------
  const creditBalance = toNumber(billing?.credits?.balance);
  const planCredits = toNumber(billing?.credits?.plan_balance);
  const purchasedCredits = toNumber(billing?.credits?.purchased_balance);
  const creditsRatio =
    monthlyCredits && monthlyCredits > 0 ? planCredits / monthlyCredits : null;

  const cardScans = billing?.usage?.card_scans;
  const scanRatio =
    cardScans && cardScans.limit ? cardScans.used / cardScans.limit : null;

  const seats = billing?.usage?.seats;
  // Olai Team is an "individual" segment plan with 3 seats, so key off the limit.
  const showSeats = Boolean(seats && (seats.limit == null || seats.limit > 1));

  const badgeScanning = billing?.entitlements?.features?.badge_scanning;
  const badgeNote =
    badgeScanning === "unlimited"
      ? "Event badge scans are unlimited on your plan and aren't counted here."
      : badgeScanning
        ? "Event badge scans aren't counted here. They use AI credits."
        : `Event badge scanning isn't included on ${planName}.`;

  return (
    <SettingsLayout activeSection="/settings/billing">
      <div className="mx-auto max-w-3xl px-8 py-8">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
              Billing
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              Your plan, usage, and payment details.
            </p>
          </div>
          {!billing?.can_manage_billing ? (
            <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">
              View only
            </span>
          ) : null}
        </div>

        {billingLoading && !billing ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <SectionLoader />
          </div>
        ) : billingError ? (
          <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-700">
            Could not load billing information.
          </div>
        ) : (
          <div className="space-y-8">
            {!billing?.stripe_configured ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                Billing is not configured in this environment. Set Stripe
                credentials on the API server to enable subscriptions.
              </div>
            ) : null}

            <div className="space-y-3">
              {isInTrial && billing?.subscription_trial_end ? (
                <div className="flex flex-col gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-sky-950">
                    Your trial ends on{" "}
                    {formatDate(billing.subscription_trial_end)}. Add a card
                    in Stripe to keep {planName} after the trial.
                  </p>
                  {showPortal ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 shrink-0 rounded-lg border-sky-200 bg-white px-4 text-sky-900 hover:bg-sky-50"
                      disabled={portalLoading}
                      onClick={() => void openPortal()}
                    >
                      {portalLoading ? "Opening…" : "Add card"}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {/* Current plan */}
              <div className="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,hsl(var(--primary))_12%,white)]">
                    <Layers className="h-5 w-5 text-primary" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
                      Current plan
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-gray-900">
                        {planName}
                      </h2>
                      {subscriptionStatus ? (
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-medium ring-1",
                            statusBadgeClass(subscriptionStatus),
                          )}
                        >
                          {statusLabel(subscriptionStatus)}
                        </span>
                      ) : null}
                    </div>
                    <p
                      className={cn(
                        "mt-0.5 text-sm",
                        billing?.cancel_at_period_end
                          ? "text-amber-700"
                          : "text-gray-500",
                      )}
                    >
                      {planSubtitle}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant={billing?.has_active_subscription ? "outline" : "default"}
                  className={cn(
                    "h-9 shrink-0 rounded-lg px-4",
                    billing?.has_active_subscription && "border-gray-200",
                  )}
                  onClick={() =>
                    void router.push(
                      workspacePath(workspaceId, "/settings/plans"),
                    )
                  }
                >
                  {!canManage
                    ? "View plans"
                    : billing?.has_active_subscription
                      ? "Change plan"
                      : "Choose a plan"}
                </Button>
              </div>
            </div>

            {/* Usage */}
            <section>
              <h2 className="text-base font-semibold text-gray-900">Usage</h2>
              <p className="mt-1 text-sm text-gray-500">
                What your workspace has used in the current billing period.
              </p>
              <div
                className={cn(
                  "mt-4 grid gap-3 sm:grid-cols-2",
                  showSeats && cardScans && "lg:grid-cols-3",
                )}
              >
                <UsageCard
                  icon={Sparkles}
                  label="AI credits"
                  value={
                    monthlyCredits === null ? "Unlimited" : formatCount(creditBalance)
                  }
                  suffix={monthlyCredits === null ? undefined : "available"}
                  meter={
                    creditsRatio != null ? (
                      <MeterBar
                        ratio={creditsRatio}
                        tone={creditsRatio <= 0.1 ? "warning" : "primary"}
                      />
                    ) : undefined
                  }
                  caption={
                    monthlyCredits && monthlyCredits > 0 ? (
                      <>
                        {formatCount(planCredits)} of {formatCount(monthlyCredits)}{" "}
                        monthly left
                        {purchasedCredits > 0
                          ? ` · ${formatCount(purchasedCredits)} purchased`
                          : ""}
                      </>
                    ) : purchasedCredits > 0 ? (
                      `${formatCount(purchasedCredits)} purchased`
                    ) : undefined
                  }
                  note="Used for contact enrichment and event badge scans."
                />

                {cardScans ? (
                  <UsageCard
                    icon={ScanLine}
                    label="Business card scans"
                    value={formatCount(cardScans.used)}
                    suffix={
                      cardScans.limit == null
                        ? "this month"
                        : `of ${formatCount(cardScans.limit)}`
                    }
                    meter={
                      scanRatio != null ? (
                        <MeterBar
                          ratio={scanRatio}
                          tone={
                            scanRatio >= 1
                              ? "danger"
                              : scanRatio >= 0.8
                                ? "warning"
                                : "primary"
                          }
                        />
                      ) : undefined
                    }
                    caption={
                      cardScans.limit == null
                        ? `Unlimited on ${planName}`
                        : scanRatio != null && scanRatio >= 1
                          ? `Limit reached · resets ${nextMonthStart()}`
                          : `Resets ${nextMonthStart()}`
                    }
                    note={badgeNote}
                  />
                ) : null}

                {showSeats && seats ? (
                  <UsageCard
                    icon={Users}
                    label="Seats"
                    value={formatCount(seats.used)}
                    suffix={
                      seats.limit == null ? "members" : `of ${formatCount(seats.limit)}`
                    }
                    meter={
                      seats.limit ? (
                        <MeterBar
                          ratio={seats.used / seats.limit}
                          tone={seats.used >= seats.limit ? "warning" : "primary"}
                        />
                      ) : undefined
                    }
                    caption={
                      seats.pending_invites
                        ? `${seats.pending_invites} pending invite${seats.pending_invites === 1 ? "" : "s"}`
                        : undefined
                    }
                    action={
                      <button
                        type="button"
                        className="text-xs font-medium text-primary hover:underline"
                        onClick={() =>
                          void router.push(
                            workspacePath(workspaceId, "/settings/team"),
                          )
                        }
                      >
                        Manage
                      </button>
                    }
                  />
                ) : null}
              </div>
            </section>

            {/* Payments (Stripe) */}
            {showPortal ? (
              <section className="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100">
                    <CreditCard className="h-5 w-5 text-gray-600" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-gray-900">
                      Payment method and invoices
                    </h2>
                    <p className="mt-0.5 text-sm text-gray-500">
                      Update your card or billing address, download invoices,
                      or cancel. Opens the secure Stripe portal.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 shrink-0 rounded-lg border-gray-200 px-4"
                  disabled={portalLoading}
                  onClick={() => void openPortal()}
                >
                  {portalLoading ? "Opening…" : "Manage in Stripe"}
                  <ExternalLink className="h-3.5 w-3.5" />
                </Button>
              </section>
            ) : canManage && !billing?.has_active_subscription ? (
              <p className="text-sm text-gray-500">
                Choose a plan to subscribe. After checkout, your payment method
                and invoices are managed in Stripe.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </SettingsLayout>
  );
}

BillingPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
