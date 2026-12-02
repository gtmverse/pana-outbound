import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useRouter } from "next/router";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import toast from "react-hot-toast";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  formatCreditBalance,
  formatUsagePair,
  usageProgressPercent,
  type BillingEntitlements,
  type BillingUsage,
} from "@/lib/planUsage";
import { planLabelFromBilling } from "@/lib/pricingPlans";

type BillingPlan = {
  lookup_key: string;
  price_id?: string;
  label: string;
  trial_days: number;
};

type BillingSummary = {
  stripe_configured: boolean;
  plans: BillingPlan[];
  default_lookup_key: string;
  default_price_id?: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  billing_price_id: string;
  billing_currency?: string;
  plan_tier?: string;
  plan_segment?: string;
  subscription_status: string;
  subscription_auto_renew?: boolean;
  cancel_at_period_end?: boolean;
  subscription_trial_end: string | null;
  subscription_current_period_end: string | null;
  has_active_subscription: boolean;
  can_manage_billing: boolean;
  individual_requires_subscription?: boolean;
  credits?: { balance?: string | number };
  entitlements?: BillingEntitlements;
  usage?: BillingUsage;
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

function formatLongDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function daysUntil(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const diff = d.getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86400000));
}

function statusBadgeClass(status: string) {
  const s = status.toLowerCase();
  if (s === "in_trial" || s === "trialing") return "bg-sky-50 text-sky-700 ring-sky-200/80";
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

function UsageMetric({
  label,
  value,
  progress,
  actionLabel,
  onAction,
  actionDisabled,
}: {
  label: string;
  value: string;
  progress?: number;
  actionLabel: string;
  onAction?: () => void;
  actionDisabled?: boolean;
}) {
  const pct =
    progress == null ? 0 : Math.min(100, Math.max(0, progress));

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 border-t border-gray-100 px-5 py-5 sm:border-l sm:border-t-0 first:sm:border-l-0">
      <p className="text-sm font-medium text-gray-900">{label}</p>
      <p className="text-sm text-gray-600">{value}</p>
      {progress != null ? (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              pct >= 100 ? "bg-orange-500" : "bg-orange-400",
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      ) : (
        <div className="h-1.5 w-full rounded-full bg-gray-100" />
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-fit rounded-lg border-gray-200 text-gray-700"
        onClick={onAction}
        disabled={actionDisabled}
      >
        {actionLabel}
      </Button>
    </div>
  );
}

function DetailCard({
  title,
  subtitle,
  actionLabel,
  onAction,
  actionDisabled,
  children,
}: {
  title: string;
  subtitle: string;
  actionLabel: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          <p className="mt-0.5 text-sm text-gray-500">{subtitle}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 shrink-0 rounded-lg border-gray-200 px-3 text-sm"
          onClick={onAction}
          disabled={actionDisabled}
        >
          {actionLabel}
        </Button>
      </div>
      {children}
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

  const { data: membersData } = useSWR(
    workspaceId ? `workspace-members-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const { data: workspaceSettings } = useSWR(
    workspaceId ? `/workspace/${workspaceId}/settings` : null,
    () => apiClient.getWorkspaceSettings(workspaceId),
  );

  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);

  const selectedPlanId = useMemo(() => {
    if (!billing?.plans?.length) return "";
    const match = billing.plans.find(
      (p) => p.lookup_key === billing.default_lookup_key,
    );
    return (match || billing.plans[0]).lookup_key;
  }, [billing]);

  const usage = billing?.usage;
  const seatCount = useMemo(() => {
    if (usage?.seats?.used != null) return Number(usage.seats.used);
    if (Array.isArray(membersData)) return membersData.length;
    if (membersData?.results && Array.isArray(membersData.results)) {
      return membersData.results.length;
    }
    return 0;
  }, [usage, membersData]);

  const subscriptionStatus = (billing?.subscription_status || "").toLowerCase();
  const isInTrial =
    subscriptionStatus === "in_trial" || subscriptionStatus === "trialing";
  const cancelAtPeriodEnd = Boolean(billing?.cancel_at_period_end);
  const trialDaysLeft = daysUntil(billing?.subscription_trial_end);
  const planName = planLabelFromBilling(billing, "Free");
  const hasPortalCustomer = Boolean(
    billing?.stripe_customer_id || billing?.stripe_subscription_id,
  );
  const cancelEndDate =
    billing?.subscription_trial_end || billing?.subscription_current_period_end;

  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    const q = router.query.checkout;
    const v = typeof q === "string" ? q : Array.isArray(q) ? q[0] : undefined;
    if (v === "success") {
      toast.success("Checkout completed. Subscription may take a moment to sync.");
      void mutateBilling();
      void router.replace(workspacePath(workspaceId, "/settings/billing"), undefined, {
        shallow: true,
      });
    } else if (v === "cancelled") {
      toast(
        "Checkout closed. Your existing plan is unchanged — cancel it from Manage plan if needed.",
      );
      void mutateBilling();
      void router.replace(workspacePath(workspaceId, "/settings/billing"), undefined, {
        shallow: true,
      });
    }
  }, [router, router.isReady, router.query.checkout, workspaceId, mutateBilling]);

  async function startCheckout() {
    if (!workspaceId) return;
    setCheckoutLoading(true);
    try {
      const res = (await apiClient.createWorkspaceBillingCheckout(workspaceId, {
        lookup_key: selectedPlanId || undefined,
        skip_trial: true,
      })) as {
        checkout_url?: string;
      };
      const url = res?.checkout_url;
      if (typeof url === "string" && url) {
        window.location.href = url;
        return;
      }
      toast.error("No checkout URL returned.");
    } catch (e) {
      const msg =
        typeof e === "object" && e && "message" in e
          ? String((e as Error).message)
          : "Could not start checkout.";
      toast.error(msg);
    } finally {
      setCheckoutLoading(false);
    }
  }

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

  const planSubtitle = cancelAtPeriodEnd
    ? `Cancels ${formatDate(cancelEndDate)}${
        isInTrial && trialDaysLeft != null
          ? ` · ${trialDaysLeft} days left on trial`
          : ""
      }`
    : isInTrial
      ? `$0.00 per user/month${
          trialDaysLeft != null ? ` · ${trialDaysLeft} days left on trial` : ""
        }`
      : billing?.has_active_subscription &&
          billing.subscription_current_period_end
        ? `Renews ${formatDate(billing.subscription_current_period_end)}`
        : billing?.has_active_subscription
          ? "Active"
          : "Start a subscription to unlock billing features";

  if (!workspaceId) {
    return (
      <SettingsLayout activeSection="/settings/billing">
        <div className="flex min-h-[50vh] items-center justify-center px-8">
          <SectionLoader />
        </div>
      </SettingsLayout>
    );
  }

  return (
    <SettingsLayout activeSection="/settings/billing">
        <div className="mx-auto max-w-5xl px-8 py-8">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
                Billing
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                Explore plans and manage your subscription, usage, and billing
                information.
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

              {cancelAtPeriodEnd && cancelEndDate ? (
                <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-amber-950">
                    Your {planName} plan is set to cancel on{" "}
                    {formatLongDate(cancelEndDate)}. You can keep it from the
                    billing portal.
                  </p>
                  {canManage ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 shrink-0 rounded-lg border-amber-200 bg-white px-4 text-amber-900 hover:bg-amber-50"
                      disabled={portalLoading || !hasPortalCustomer}
                      onClick={() => void openPortal()}
                    >
                      Manage plan
                    </Button>
                  ) : null}
                </div>
              ) : isInTrial && billing?.subscription_trial_end ? (
                <div className="flex flex-col gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-sky-950">
                    Your trial ends on{" "}
                    {formatLongDate(billing.subscription_trial_end)}. Please add
                    card details to keep your {planName} plan after trial ends.
                  </p>
                  {canManage ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 shrink-0 rounded-lg border-sky-200 bg-white px-4 text-sky-900 hover:bg-sky-50"
                      disabled={portalLoading || !hasPortalCustomer}
                      onClick={() => void openPortal()}
                    >
                      Add card
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                <div className="flex flex-col gap-4 border-b border-gray-100 p-5 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-gray-900">
                        {planName}
                      </h2>
                        {subscriptionStatus ? (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-xs font-medium ring-1",
                              statusBadgeClass(
                                cancelAtPeriodEnd
                                  ? "non_renewing"
                                  : subscriptionStatus,
                              ),
                            )}
                          >
                            {cancelAtPeriodEnd
                              ? "Cancels"
                              : statusLabel(subscriptionStatus)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-gray-500">{planSubtitle}</p>
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 rounded-lg border-gray-200 px-4"
                        disabled={
                          checkoutLoading ||
                          Boolean(billing?.has_active_subscription) ||
                          !billing?.plans?.length
                        }
                        onClick={() => void startCheckout()}
                      >
                        {checkoutLoading ? "Opening…" : "Explore plans"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 rounded-lg border-gray-200 px-4"
                        disabled={portalLoading || !hasPortalCustomer}
                        onClick={() => void openPortal()}
                      >
                        {portalLoading ? "Opening…" : "Manage plan"}
                      </Button>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col sm:flex-row">
                  <UsageMetric
                    label="Seats"
                    value={
                      usage?.seats
                        ? formatUsagePair(usage.seats)
                        : `${seatCount} member${seatCount === 1 ? "" : "s"}`
                    }
                    progress={usageProgressPercent(usage?.seats)}
                    actionLabel="Manage seats"
                    onAction={() =>
                      router.push(workspacePath(workspaceId, "/settings/team"))
                    }
                  />
                  <UsageMetric
                    label="Contacts"
                    value={formatUsagePair(usage?.contacts)}
                    progress={usageProgressPercent(usage?.contacts)}
                    actionLabel="View leads"
                    onAction={() =>
                      router.push(workspacePath(workspaceId, "/leads"))
                    }
                  />
                  <UsageMetric
                    label="AI credits"
                    value={formatCreditBalance(usage?.ai_credits)}
                    progress={
                      usage?.ai_credits?.monthly_grant != null &&
                      Number(usage.ai_credits.monthly_grant) > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (Number(usage.ai_credits.plan_spent ?? 0) /
                                Number(usage.ai_credits.monthly_grant)) *
                                100,
                            ),
                          )
                        : undefined
                    }
                    actionLabel="Usage"
                    onAction={() => canManage && void openPortal()}
                    actionDisabled={!canManage || portalLoading || !hasPortalCustomer}
                  />
                </div>
                <div className="flex flex-col border-t border-gray-100 sm:flex-row">
                  <UsageMetric
                    label="Emails this month"
                    value={formatUsagePair(usage?.emails_month)}
                    progress={usageProgressPercent(usage?.emails_month)}
                    actionLabel="Campaigns"
                    onAction={() =>
                      router.push(
                        workspacePath(workspaceId, "/email-campaigns"),
                      )
                    }
                  />
                  <UsageMetric
                    label="Badge scans"
                    value={formatUsagePair(usage?.badge_scans)}
                    progress={usageProgressPercent(usage?.badge_scans)}
                    actionLabel="Leads"
                    onAction={() =>
                      router.push(workspacePath(workspaceId, "/leads"))
                    }
                  />
                  <div className="hidden min-w-0 flex-1 sm:block" />
                </div>
              </div>

              <div>
                <h2 className="text-base font-semibold text-gray-900">
                  Billing details
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  Manage your payment methods and billing information.
                </p>
                <div className="mt-5 grid gap-4 lg:grid-cols-2">
                  <DetailCard
                    title="Address"
                    subtitle="Update your billing address"
                    actionLabel="Edit"
                    onAction={() => canManage && void openPortal()}
                    actionDisabled={!canManage || portalLoading || !hasPortalCustomer}
                  >
                    <dl className="space-y-3 text-sm">
                      <div>
                        <dt className="text-gray-500">Email</dt>
                        <dd className="mt-0.5 font-medium text-gray-900">
                          {userData?.user?.email || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-gray-500">Company name</dt>
                        <dd className="mt-0.5 font-medium text-gray-900">
                          {workspaceSettings?.name ||
                            userData?.active_workspace?.name ||
                            "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-gray-500">Address</dt>
                        <dd className="mt-0.5 font-medium text-gray-900">
                          {workspaceSettings?.metadata?.description ||
                            workspaceSettings?.domain ||
                            "Not provided"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-gray-500">Tax ID</dt>
                        <dd className="mt-0.5 font-medium text-gray-900">
                          Not provided
                        </dd>
                      </div>
                    </dl>
                  </DetailCard>

                  <DetailCard
                    title="Payment"
                    subtitle="Manage your payment methods"
                    actionLabel="Add"
                    onAction={() => canManage && void openPortal()}
                    actionDisabled={!canManage || portalLoading || !hasPortalCustomer}
                  >
                    <p className="text-sm text-gray-500">
                      {hasPortalCustomer
                        ? "Add or update cards and payment methods in the billing portal."
                        : "Start checkout to add a payment method."}
                    </p>
                    {canManage && !hasPortalCustomer ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-4 h-8 rounded-lg border-gray-200"
                        disabled={checkoutLoading}
                        onClick={() => void startCheckout()}
                      >
                        Start checkout
                      </Button>
                    ) : null}
                  </DetailCard>
                </div>
              </div>

              <div>
                <h2 className="text-base font-semibold text-gray-900">History</h2>
                <p className="mt-1 text-sm text-gray-500">
                  View and track your past invoices and payment history.
                </p>
                <div className="mt-5 overflow-hidden rounded-lg border border-gray-200 bg-white">
                  <div className="grid grid-cols-[1fr_auto_auto_auto] gap-4 border-b border-gray-100 bg-gray-50/80 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    <span>Reference</span>
                    <span className="hidden sm:block">Total incl. tax</span>
                    <span className="hidden sm:block">Date</span>
                    <span className="sr-only">Actions</span>
                  </div>
                  <div className="flex flex-col items-start justify-between gap-4 px-5 py-8 sm:flex-row sm:items-center">
                    <p className="text-sm text-gray-500">
                      Invoices are available in the billing portal after your
                      first payment.
                    </p>
                    {canManage && hasPortalCustomer ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 rounded-lg border-gray-200 px-3"
                        disabled={portalLoading}
                        onClick={() => void openPortal()}
                      >
                        Open billing portal
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>

              {canManage && hasPortalCustomer ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-lg border-gray-200 px-4 text-gray-700"
                  disabled={portalLoading}
                  onClick={() => void openPortal()}
                >
                  Cancel subscription
                </Button>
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
