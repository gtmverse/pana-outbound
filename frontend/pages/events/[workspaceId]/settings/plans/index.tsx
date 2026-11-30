// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import { Check, Layers, Minus, Pencil, X } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  SettingsEntityPageHeader,
} from "@/components/settings/settings-entity-ui";
import {
  plansForSegment,
  CREDIT_PACKS,
  TEAM_FEATURE_COMPARISON,
  formatPlanPrice,
  planIdFromBilling,
  planLabelFromBilling,
  planRank,
  stripeLookupKeyForPlan,
  PUBLIC_PRICING_URL,
  type PlanCellValue,
  type PricingAddon,
  type PricingPlan,
} from "@/lib/pricingPlans";
import toast from "react-hot-toast";

const DEFAULT_CREDIT_PACK_INDEX = Math.max(
  0,
  CREDIT_PACKS.findIndex((pack) => pack.popular),
);

/** Popular / featured accents — follow workspace `--primary`, same as Billing. */
const FEATURED = {
  card: "border-primary shadow-[0_0_0_1px_hsl(var(--primary))]",
  badge: "bg-primary text-primary-foreground",
  column:
    "bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:bg-[color-mix(in_srgb,hsl(var(--primary))_8%,hsl(var(--card)))]",
  limits:
    "bg-[color-mix(in_srgb,hsl(var(--primary))_10%,white)] text-gray-900 dark:bg-[color-mix(in_srgb,hsl(var(--primary))_16%,hsl(var(--card)))]",
};

function daysUntil(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.ceil((d.getTime() - Date.now()) / 86400000));
}

function formatPlanLimits(plan: PricingPlan) {
  return [plan.events, plan.seats, plan.contacts, plan.aiCredits]
    .filter(Boolean)
    .join(" · ");
}

function ComparisonCell({ value }: { value: PlanCellValue }) {
  if (value === true) {
    return (
      <Check className="mx-auto h-4 w-4 text-primary" strokeWidth={2} />
    );
  }
  if (value === false) {
    return <Minus className="mx-auto h-4 w-4 text-gray-300" strokeWidth={2} />;
  }
  return <span className="text-sm text-gray-700">{value}</span>;
}

function formatRenewDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function CurrentPlanCard({
  plan,
  planLabel,
  region,
  isInTrial,
  trialDaysLeft,
  hasActiveSubscription,
  subscriptionStatus,
  renewsAt,
  seatCount,
  onManage,
}) {
  const priceAmount = isInTrial
    ? region === "india"
      ? "₹0"
      : "$0.00"
    : formatPlanPrice(plan, region);

  const billingPhrase = plan.priceLabel
    ? plan.id === "enterprise"
      ? "Custom volume pricing"
      : plan.comingSoon
        ? "Roadmap pricing"
        : "Listed price"
    : "per month";

  const showCurrent = hasActiveSubscription || isInTrial || Boolean(planLabel);
  const statusLabel =
    subscriptionStatus === "active" || subscriptionStatus === "trialing"
      ? subscriptionStatus === "trialing"
        ? "Trial"
        : "Active"
      : subscriptionStatus === "in_trial"
        ? "Trial"
        : subscriptionStatus
          ? subscriptionStatus.replace(/_/g, " ")
          : null;

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {showCurrent ? (
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">
                Current
              </span>
            ) : null}
            {isInTrial && trialDaysLeft != null ? (
              <span className="text-xs text-gray-500">
                {trialDaysLeft} days left on trial
              </span>
            ) : null}
            {!isInTrial && renewsAt ? (
              <span className="text-xs text-gray-500">Renews {renewsAt}</span>
            ) : null}
          </div>

          <div className="mt-3 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,hsl(var(--primary))_12%,white)]">
              <Layers
                className="h-5 w-5 text-primary"
                strokeWidth={1.75}
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-gray-900">
                  {planLabel || plan.name}
                </h2>
                {isInTrial ? (
                  <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 ring-1 ring-sky-200/80">
                    Trial
                  </span>
                ) : statusLabel && hasActiveSubscription ? (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200/80">
                    {statusLabel}
                  </span>
                ) : null}
              </div>

              <p className="mt-1 text-sm text-gray-500">
                {priceAmount} {billingPhrase}
              </p>

              <p className="mt-1.5 text-sm text-gray-500">
                {formatPlanLimits(plan)}
              </p>

              {seatCount > 0 ? (
                <p className="mt-1 text-xs text-gray-400">
                  {seatCount} workspace member{seatCount === 1 ? "" : "s"}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 shrink-0 rounded-lg border-gray-200 px-4"
          onClick={onManage}
        >
          <Pencil className="h-4 w-4" />
          Manage plan
        </Button>
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  region,
  isCurrent,
  ctaLabel,
  disabled: disabledProp,
  busy,
  onSelect,
}: {
  plan: PricingPlan;
  region: "us" | "india";
  isCurrent: boolean;
  ctaLabel: string;
  disabled?: boolean;
  busy?: boolean;
  onSelect: () => void;
}) {
  const price = formatPlanPrice(plan, region);
  const isEnterprise = plan.id === "enterprise";
  const disabled =
    Boolean(disabledProp) ||
    Boolean(plan.comingSoon && !isEnterprise) ||
    Boolean(busy);

  return (
    <div
      className={cn(
        "flex flex-col rounded-lg border bg-white",
        plan.popular ? FEATURED.card : "border-gray-200",
        plan.comingSoon && !plan.popular && "opacity-80",
      )}
    >
      {plan.popular ? (
        <div className="flex justify-center border-b border-gray-100 px-5 py-2.5">
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
              FEATURED.badge,
            )}
          >
            Popular
          </span>
        </div>
      ) : plan.comingSoon ? (
        <div className="flex justify-center border-b border-gray-100 px-5 py-2.5">
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
            Later
          </span>
        </div>
      ) : null}
      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-lg font-semibold text-gray-900">{plan.name}</h3>
        <p className="mt-1 text-sm text-gray-500">{plan.description}</p>

        <div className="mt-4">
          <p className="text-2xl font-semibold tracking-tight text-gray-900">
            {price}
            {!plan.priceLabel && plan.monthlyPriceUsd !== 0 ? (
              <span className="text-sm font-normal text-gray-500"> / Month</span>
            ) : null}
          </p>
          <span
            className={cn(
              "mt-2 inline-block rounded-md px-2.5 py-1 text-xs font-medium",
              plan.popular ? FEATURED.limits : "bg-gray-100 text-gray-700",
            )}
          >
            {formatPlanLimits(plan)}
          </span>
        </div>

        <Button
          type="button"
          variant={isCurrent || !plan.popular || disabled ? "outline" : "default"}
          className={cn(
            "mt-4 h-9 w-full rounded-lg text-sm font-medium",
            (isCurrent || disabled) && "border-gray-200 text-gray-500",
            !isCurrent && !plan.popular && !disabled && "border-gray-200",
          )}
          disabled={disabled && !isEnterprise}
          onClick={onSelect}
        >
          {busy ? "Updating…" : ctaLabel}
        </Button>

        <div className="mt-5 space-y-4 border-t border-gray-100 pt-5">
          {plan.featureSections.map((section) => (
            <div key={section.title}>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
                {section.title}
              </p>
              <ul className="mt-2 space-y-1.5">
                {section.items.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-sm text-gray-600"
                  >
                    <Check
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                      strokeWidth={2}
                    />
                    <span>{item}</span>
                  </li>
                ))}
                {section.excluded?.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-sm text-gray-400"
                  >
                    <X className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {!plan.comingSoon ? (
          <p className="mt-4 text-xs text-gray-400">14-day free trial</p>
        ) : null}
      </div>
    </div>
  );
}

function CreditPackPicker({
  packs,
  selectedIndex,
  onSelectIndex,
  onBuy,
  buying,
  canBuy,
}: {
  packs: PricingAddon[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  onBuy: (addon: PricingAddon) => void;
  buying?: boolean;
  canBuy?: boolean;
}) {
  const selected =
    packs[Math.min(Math.max(selectedIndex, 0), packs.length - 1)] || packs[0];
  if (!selected) return null;

  const perCredit =
    selected.credits && selected.priceUsd
      ? `$${(selected.priceUsd / selected.credits).toFixed(3)} / credit`
      : null;

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-6 sm:p-8">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-gray-500">Selected pack</p>
          <p className="mt-1 text-3xl font-semibold tracking-tight text-gray-900">
            {selected.credits?.toLocaleString()} credits
          </p>
          <p className="mt-2 text-2xl font-semibold text-gray-900">
            {selected.price}
            {perCredit ? (
              <span className="ml-2 text-sm font-normal text-gray-500">
                {perCredit}
              </span>
            ) : null}
          </p>
          {selected.footnote ? (
            <p className="mt-2 text-xs text-emerald-700">{selected.footnote}</p>
          ) : (
            <p className="mt-2 text-sm text-gray-500">{selected.description}</p>
          )}
        </div>
        <Button
          type="button"
          size="lg"
          className="w-full shrink-0 sm:w-auto sm:min-w-[160px]"
          disabled={!canBuy || buying || !selected.lookupKey}
          onClick={() => onBuy(selected)}
        >
          {buying ? "Redirecting…" : "Buy credits"}
        </Button>
      </div>

      <div className="mt-8">
        <input
          type="range"
          min={0}
          max={Math.max(packs.length - 1, 0)}
          step={1}
          value={selectedIndex}
          aria-label="Choose credit pack"
          onChange={(event) => onSelectIndex(Number(event.target.value))}
          className="h-2 w-full cursor-pointer appearance-none rounded-full bg-gray-200 accent-[hsl(var(--primary))]"
        />
        {/*
          Native range thumbs sit inset by ~half thumb width.
          Inset this label rail the same so stop centers match the thumb.
        */}
        <div className="relative mx-[9px] mt-3 h-10">
          {packs.map((pack, index) => {
            const last = Math.max(packs.length - 1, 1);
            const pct = (index / last) * 100;
            return (
              <button
                key={pack.lookupKey || pack.title}
                type="button"
                onClick={() => onSelectIndex(index)}
                style={{ left: `${pct}%` }}
                className={cn(
                  "absolute top-0 -translate-x-1/2 text-center text-xs transition-colors",
                  index === selectedIndex
                    ? "font-semibold text-gray-900"
                    : "text-gray-400 hover:text-gray-600",
                )}
              >
                <span className="block whitespace-nowrap">
                  {pack.credits?.toLocaleString()}
                </span>
                <span className="mt-0.5 block whitespace-nowrap">
                  {pack.price}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function PlansPage() {
  const router = useRouter();
  const rawWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawWs === "string" ? rawWs : Array.isArray(rawWs) ? rawWs[0] : undefined;

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;

  const billingKey = workspaceId ? ["workspace-billing", workspaceId] : null;
  const { data: billing, isLoading, mutate: mutateBilling } = useSWR(
    billingKey,
    () => apiClient.getWorkspaceBilling(workspaceId),
  );
  const creditPackConfirmRef = useRef("");

  const { data: membersData } = useSWR(
    workspaceId ? `workspace-members-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const seatCount = useMemo(() => {
    if (Array.isArray(membersData)) return membersData.length;
    if (membersData?.results && Array.isArray(membersData.results)) {
      return membersData.results.length;
    }
    return 0;
  }, [membersData]);

  const currentPlanId = planIdFromBilling(billing);
  const teamPlans = plansForSegment("team");
  const isFreePlan =
    currentPlanId === "free" ||
    (billing?.entitlements?.plan_tier || billing?.plan_tier || "")
      .toLowerCase()
      .trim() === "free";
  const currentPlan = isFreePlan
    ? {
        id: "free",
        segment: "team" as const,
        name: "Free",
        description: "No paid subscription on this workspace.",
        monthlyPriceUsd: 0,
        monthlyPriceInr: null,
        priceLabel: "No paid subscription",
        cta: "Choose a plan",
        events: "Limited",
        seats: "1 user",
        contacts: "10 contacts",
        aiCredits: "0 AI credits/mo",
        highlight: [] as string[],
        featureSections: [] as PricingPlan["featureSections"],
      }
    : teamPlans.find((p) => p.id === currentPlanId) ||
      teamPlans.find((p) => p.id === "business") ||
      teamPlans[0];

  const billingPlanLabel = isFreePlan
    ? "Free"
    : planLabelFromBilling(billing, currentPlan?.name || "Business");

  const segmentPlans = teamPlans;
  const comparisonRows = TEAM_FEATURE_COMPARISON;
  const [creditPackIndex, setCreditPackIndex] = useState(DEFAULT_CREDIT_PACK_INDEX);
  const [buyingCredits, setBuyingCredits] = useState(false);
  const canManageBilling = Boolean(billing?.can_manage_billing);

  const subscriptionStatus = (billing?.subscription_status || "").toLowerCase();
  const isInTrial =
    subscriptionStatus === "in_trial" || subscriptionStatus === "trialing";
  const trialDaysLeft = daysUntil(billing?.subscription_trial_end);
  const hasActiveSubscription = Boolean(billing?.has_active_subscription);
  const pendingPlanChange = billing?.pending_plan_change || null;
  const pendingPlanId = pendingPlanChange?.plan_tier
    ? planIdFromBilling({ plan_tier: pendingPlanChange.plan_tier })
    : "";
  const [changingPlanId, setChangingPlanId] = useState("");

  function planCtaLabel(plan: PricingPlan, isCurrent: boolean) {
    if (isCurrent && pendingPlanChange) return "Keep current plan";
    if (isCurrent && isInTrial) return "End trial & activate";
    if (isCurrent) return "Current plan";
    if (plan.comingSoon && plan.id !== "enterprise") return "Coming soon";
    if (plan.id === "enterprise") return plan.cta;
    if (pendingPlanId && plan.id === pendingPlanId) return "Downgrade scheduled";
    if (!hasActiveSubscription || isFreePlan) return plan.cta;
    const currentRank = planRank(currentPlanId);
    const targetRank = planRank(plan.id);
    if (targetRank > currentRank) return `Upgrade to ${plan.name}`;
    if (targetRank < currentRank) return `Downgrade to ${plan.name}`;
    return plan.cta;
  }

  function goToBilling() {
    if (!workspaceId) return;
    void router.push(workspacePath(workspaceId, "/settings/billing"));
  }

  useEffect(() => {
    if (!workspaceId || !router.isReady) return;
    const checkout = router.query.checkout;
    const sessionId =
      typeof router.query.session_id === "string"
        ? router.query.session_id
        : Array.isArray(router.query.session_id)
          ? router.query.session_id[0]
          : "";
    if (checkout !== "credit_pack_success" || !sessionId) return;
    if (creditPackConfirmRef.current === sessionId) return;
    creditPackConfirmRef.current = sessionId;

    let cancelled = false;
    (async () => {
      try {
        const res = await apiClient.confirmWorkspaceCreditPackCheckout(
          workspaceId,
          { session_id: sessionId },
        );
        if (cancelled) return;
        const credits = Number(res?.credits || 0);
        toast.success(
          credits > 0
            ? `Added ${credits.toLocaleString()} AI credits to your balance.`
            : "Credit pack purchase confirmed.",
        );
        await mutateBilling();
      } catch (err: any) {
        if (!cancelled) {
          toast.error(
            err?.message || "Could not confirm credit pack purchase.",
          );
        }
      } finally {
        if (!cancelled) {
          const nextQuery = { ...router.query };
          delete nextQuery.checkout;
          delete nextQuery.session_id;
          void router.replace(
            { pathname: router.pathname, query: nextQuery },
            undefined,
            { shallow: true },
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [workspaceId, router.isReady, router.query.checkout, router.query.session_id]);

  async function handleBuyCreditPack(addon: PricingAddon) {
    if (!workspaceId || !addon.lookupKey) return;
    if (!canManageBilling) {
      toast.error("Only workspace admins can buy credit packs");
      return;
    }
    setBuyingCredits(true);
    try {
      const res = await apiClient.createWorkspaceCreditPackCheckout(workspaceId, {
        lookup_key: addon.lookupKey,
        return_path: `/events/${workspaceId}/settings/plans`,
      });
      if (res?.checkout_url) {
        window.location.href = res.checkout_url;
        return;
      }
      toast.error(res?.error || "Could not start credit pack checkout");
    } catch (err: any) {
      toast.error(err?.message || "Could not start credit pack checkout");
    } finally {
      setBuyingCredits(false);
    }
  }

  async function handlePlanSelect(plan: PricingPlan) {
    if (plan.id === "enterprise") {
      window.open(PUBLIC_PRICING_URL, "_blank");
      return;
    }
    if (plan.comingSoon) return;
    if (!workspaceId) return;
    if (plan.id === currentPlanId && !pendingPlanChange && !isInTrial) return;

    const lookupKey = stripeLookupKeyForPlan(plan.id, "us");
    if (!lookupKey) {
      goToBilling();
      return;
    }

    // Existing subscription → in-app change (prorated upgrade / period-end downgrade).
    if (hasActiveSubscription && !isFreePlan) {
      if (!canManageBilling) {
        toast.error("Only workspace admins can change plans");
        return;
      }
      setChangingPlanId(plan.id);
      try {
        const res = await apiClient.changeWorkspaceBillingPlan(workspaceId, {
          lookup_key: lookupKey,
        });
        const action = res?.action;
        if (action === "upgraded") {
          toast.success(
            res?.trial_ended
              ? `Upgraded to ${res?.label || plan.name}. Trial ended — billing is active.`
              : `Upgraded to ${res?.label || plan.name}. Proration applied.`,
          );
        } else if (action === "trial_ended") {
          toast.success(
            `Trial ended. ${res?.label || plan.name} is now active.`,
          );
        } else if (action === "downgrade_scheduled") {
          toast.success(
            `Downgrade to ${res?.pending_label || plan.name} scheduled for ${
              res?.effective_at
                ? new Date(res.effective_at).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : "period end"
            }.`,
          );
        } else if (action === "cancelled_pending") {
          toast.success("Scheduled plan change cancelled.");
        } else {
          toast.success(res?.label ? `On ${res.label}` : "Plan updated");
        }
        await mutateBilling();
      } catch (err: any) {
        toast.error(err?.message || "Could not change plan");
      } finally {
        setChangingPlanId("");
      }
      return;
    }

    try {
      const res = await apiClient.createWorkspaceBillingCheckout(workspaceId, {
        lookup_key: lookupKey,
        return_path: `/events/${workspaceId}/settings/billing`,
        skip_trial: true,
      });
      if (res?.checkout_url) {
        window.location.href = res.checkout_url;
        return;
      }
      toast.error(res?.error || "Could not start checkout");
    } catch (err: any) {
      toast.error(err?.message || "Could not start checkout");
    }
  }

  return (
    <SettingsLayout activeSection="/settings/plans">
      <div className="flex h-full flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Plans"
            subtitle="Teams pricing that grows with your events."
          />

          {isLoading ? (
            <SectionLoader className="py-16" />
          ) : (
            <div className="space-y-8">
              <CurrentPlanCard
                plan={currentPlan}
                planLabel={billingPlanLabel || currentPlan.name}
                region="us"
                isInTrial={isInTrial}
                trialDaysLeft={trialDaysLeft}
                hasActiveSubscription={hasActiveSubscription}
                subscriptionStatus={subscriptionStatus}
                renewsAt={formatRenewDate(billing?.subscription_current_period_end)}
                seatCount={seatCount}
                onManage={goToBilling}
              />

              {pendingPlanChange?.label ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                  Downgrade to <span className="font-medium">{pendingPlanChange.label}</span>
                  {pendingPlanChange.effective_at
                    ? ` scheduled for ${formatRenewDate(pendingPlanChange.effective_at)}`
                    : " scheduled for period end"}
                  . Current limits stay until then. Choose your current plan again to
                  cancel.
                </div>
              ) : null}

              <section>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {segmentPlans.map((plan) => {
                    const isCurrent = !isFreePlan && plan.id === currentPlanId;
                    return (
                      <PlanCard
                        key={plan.id}
                        plan={plan}
                        region="us"
                        isCurrent={isCurrent}
                        ctaLabel={planCtaLabel(plan, isCurrent)}
                        busy={changingPlanId === plan.id}
                        disabled={
                          Boolean(changingPlanId) ||
                          (isCurrent && !pendingPlanChange && !isInTrial) ||
                          (Boolean(pendingPlanId) &&
                            plan.id === pendingPlanId &&
                            !isCurrent)
                        }
                        onSelect={() => handlePlanSelect(plan)}
                      />
                    );
                  })}
                </div>
                <p className="mt-3 text-center text-xs text-gray-400">
                  {hasActiveSubscription
                    ? "Upgrades apply immediately with Stripe proration. Downgrades take effect at period end."
                    : "Enterprise is custom — contact sales when you need it."}
                </p>
              </section>

              <section>
                <div className="mb-4">
                  <h2 className="text-base font-semibold text-gray-900">
                    Buy AI credits
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    One-time top-ups. Credits are added to your workspace balance after payment.
                  </p>
                </div>
                <CreditPackPicker
                  packs={CREDIT_PACKS}
                  selectedIndex={creditPackIndex}
                  onSelectIndex={setCreditPackIndex}
                  canBuy={canManageBilling}
                  buying={buyingCredits}
                  onBuy={handleBuyCreditPack}
                />
              </section>

              <section>
                <div className="mb-4">
                  <h2 className="text-base font-semibold text-gray-900">
                    Every feature, side by side
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    Teams tiers from Professional through Enterprise.
                  </p>
                </div>

                <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
                  <table className="w-full min-w-[720px] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-gray-200">
                        <th className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Feature
                        </th>
                        {segmentPlans.map((plan) => {
                          const isCurrent = plan.id === currentPlanId;
                          return (
                            <th
                              key={plan.id}
                              className={cn(
                                "min-w-[120px] px-3 py-4 text-center align-bottom",
                                plan.popular && FEATURED.column,
                              )}
                            >
                              {plan.popular ? (
                                <span
                                  className={cn(
                                    "mb-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                                    FEATURED.badge,
                                  )}
                                >
                                  Popular
                                </span>
                              ) : plan.comingSoon ? (
                                <span className="mb-2 inline-block rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                                  Later
                                </span>
                              ) : (
                                <span
                                  className="mb-2 inline-block h-[22px]"
                                  aria-hidden
                                />
                              )}
                              <p className="font-semibold text-gray-900">
                                {plan.name}
                              </p>
                              <p className="mt-1 text-xs font-normal text-gray-500">
                                {formatPlanPrice(plan, "us")}
                                {!plan.priceLabel && plan.monthlyPriceUsd
                                  ? "/mo"
                                  : ""}
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                variant={
                                  plan.popular && !isCurrent
                                    ? "default"
                                    : "outline"
                                }
                                disabled={
                                  Boolean(changingPlanId) ||
                                  (isCurrent && !pendingPlanChange) ||
                                  (Boolean(pendingPlanId) &&
                                    plan.id === pendingPlanId &&
                                    !isCurrent) ||
                                  (Boolean(plan.comingSoon) &&
                                    plan.id !== "enterprise")
                                }
                                className={cn(
                                  "mt-3 h-8 w-full rounded-lg text-xs font-medium",
                                  isCurrent && "border-gray-200 text-gray-400",
                                  !isCurrent &&
                                    !plan.popular &&
                                    "border-gray-200",
                                )}
                                onClick={() => handlePlanSelect(plan)}
                              >
                                {changingPlanId === plan.id
                                  ? "Updating…"
                                  : planCtaLabel(plan, isCurrent)}
                              </Button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {comparisonRows.map((row) => {
                        if (row.type === "section") {
                          return (
                            <tr key={`section-${row.label}`}>
                              <td
                                colSpan={segmentPlans.length + 1}
                                className="border-t border-gray-200 bg-gray-50 px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-500"
                              >
                                {row.label}
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr
                            key={row.label}
                            className="border-b border-gray-100 last:border-0"
                          >
                            <td
                              className={cn(
                                "px-5 py-3 text-gray-900",
                                row.indent && "pl-8",
                              )}
                            >
                              {row.label}
                            </td>
                            {segmentPlans.map((plan) => (
                              <td
                                key={plan.id}
                                className={cn(
                                  "px-3 py-3 text-center",
                                  plan.popular && FEATURED.column,
                                )}
                              >
                                <ComparisonCell
                                  value={row.values[plan.id] ?? false}
                                />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </SettingsLayout>
  );
}

PlansPage.getLayout = function getLayout(page) {
  return page;
};
