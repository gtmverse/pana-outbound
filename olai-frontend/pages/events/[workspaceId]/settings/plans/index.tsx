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
  individualCheckoutPlans,
  SEGMENT_TABS,
  REGION_TABS,
  CREDIT_PACKS,
  TEAM_FEATURE_COMPARISON,
  INDIVIDUAL_FEATURE_COMPARISON,
  OLAI_SALES_URL,
  olaiComparisonPlans,
  formatPlanPrice,
  planIdFromBilling,
  planLabelFromBilling,
  planRank,
  segmentForPlanId,
  stripeLookupKeyForPlan,
  PUBLIC_PRICING_URL,
  type BillingInterval,
  type PlanSegment,
  type PriceRegion,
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
  card: "border-transparent bg-[linear-gradient(180deg,color-mix(in_srgb,hsl(var(--primary))_5%,white)_0%,white_42%)] shadow-[0_0_0_1.5px_hsl(var(--primary)),0_18px_40px_-18px_color-mix(in_srgb,hsl(var(--primary))_45%,transparent)]",
  badge:
    "bg-[color-mix(in_srgb,hsl(var(--primary))_12%,white)] text-primary ring-1 ring-inset ring-[color-mix(in_srgb,hsl(var(--primary))_25%,white)]",
  column: "bg-[color-mix(in_srgb,hsl(var(--primary))_4%,white)]",
  check: "bg-[color-mix(in_srgb,hsl(var(--primary))_12%,white)] text-primary",
};

function daysUntil(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.ceil((d.getTime() - Date.now()) / 86400000));
}

function planLimits(plan: PricingPlan) {
  return [plan.events, plan.seats, plan.contacts, plan.aiCredits].filter(Boolean);
}

function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { id: T; label: string; hint?: string }[];
}) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-full border border-gray-200/80 bg-gray-50 p-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          className={cn(
            "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-all duration-200",
            value === option.id
              ? "bg-white text-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_rgba(0,0,0,0.04)]"
              : "text-gray-500 hover:text-gray-900",
          )}
        >
          {option.label}
          {option.hint ? (
            <span className="rounded-full bg-emerald-50 px-1.5 py-px text-[10px] font-semibold text-emerald-700">
              {option.hint}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

function ComparisonCell({ value }: { value: PlanCellValue }) {
  if (value === true) {
    return (
      <span
        className={cn(
          "mx-auto flex h-5 w-5 items-center justify-center rounded-full",
          FEATURED.check,
        )}
      >
        <Check className="h-3 w-3" strokeWidth={2.5} />
      </span>
    );
  }
  if (value === false) {
    return <Minus className="mx-auto h-3.5 w-3.5 text-gray-300" strokeWidth={2} />;
  }
  return <span className="text-[13px] font-medium text-gray-700">{value}</span>;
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

  const limits = planLimits(plan);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[color-mix(in_srgb,hsl(var(--primary))_10%,transparent)] blur-3xl"
      />
      <div className="relative flex flex-col gap-6 p-6 sm:flex-row sm:items-start sm:justify-between sm:p-7">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,hsl(var(--primary))_10%,white)] ring-1 ring-inset ring-[color-mix(in_srgb,hsl(var(--primary))_18%,white)]">
            <Layers className="h-5 w-5 text-primary" strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {showCurrent ? (
                <span className="font-medium uppercase tracking-[0.08em] text-gray-400">
                  Current plan
                </span>
              ) : null}
              {isInTrial && trialDaysLeft != null ? (
                <span className="text-gray-400">· {trialDaysLeft} days left on trial</span>
              ) : null}
              {!isInTrial && renewsAt ? (
                <span className="text-gray-400">· Renews {renewsAt}</span>
              ) : null}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-gray-900">
                {planLabel || plan.name}
              </h2>
              {isInTrial ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 ring-1 ring-inset ring-sky-200/80">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                  Trial
                </span>
              ) : statusLabel && hasActiveSubscription ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium capitalize text-emerald-700 ring-1 ring-inset ring-emerald-200/80">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {statusLabel}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-gray-500">
              <span className="font-medium text-gray-900">{priceAmount}</span>{" "}
              {billingPhrase}
              {seatCount > 0
                ? ` · ${seatCount} workspace member${seatCount === 1 ? "" : "s"}`
                : ""}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 shrink-0 rounded-lg border-gray-200 bg-white px-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:bg-gray-50"
          onClick={onManage}
        >
          <Pencil className="h-3.5 w-3.5" />
          Manage plan
        </Button>
      </div>

      {limits.length ? (
        <div className="relative grid grid-cols-1 divide-y divide-gray-100 border-t border-gray-100 bg-gray-50/60 sm:grid-cols-[repeat(auto-fit,minmax(0,1fr))] sm:divide-x sm:divide-y-0">
          {limits.map((limit) => (
            <div key={limit} className="px-6 py-3.5 text-[13px] font-medium text-gray-700 sm:px-7">
              {limit}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PlanCard({
  plan,
  region,
  interval = "monthly",
  isCurrent,
  ctaLabel,
  disabled: disabledProp,
  busy,
  onSelect,
}: {
  plan: PricingPlan;
  region: PriceRegion;
  interval?: BillingInterval;
  isCurrent: boolean;
  ctaLabel: string;
  disabled?: boolean;
  busy?: boolean;
  onSelect: () => void;
}) {
  const price = formatPlanPrice(plan, region, interval);
  const isEnterprise = plan.id === "enterprise" || Boolean(plan.salesCta);
  const disabled =
    Boolean(disabledProp) ||
    Boolean(plan.comingSoon && !isEnterprise) ||
    Boolean(busy);
  const showPeriod = !plan.priceLabel && plan.monthlyPriceUsd !== 0;

  return (
    <div
      className={cn(
        "relative flex flex-col rounded-2xl border bg-white p-6 transition-shadow duration-200",
        plan.popular
          ? FEATURED.card
          : "border-gray-200/80 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.12)]",
        plan.comingSoon && !plan.popular && "opacity-80",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-gray-900">
          {plan.name}
        </h3>
        {plan.popular ? (
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
              FEATURED.badge,
            )}
          >
            Most popular
          </span>
        ) : plan.comingSoon ? (
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-semibold text-gray-500">
            Later
          </span>
        ) : isCurrent ? (
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-semibold text-gray-600">
            Your plan
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 min-h-[40px] text-[13px] leading-5 text-gray-500">
        {plan.description}
      </p>

      <div className="mt-5 flex items-baseline gap-1">
        <span className="text-[34px] font-semibold leading-none tracking-[-0.03em] text-gray-900">
          {price}
        </span>
        {showPeriod ? (
          <span className="text-[13px] text-gray-400">
            {interval === "yearly" ? "/ year" : "/ month"}
          </span>
        ) : null}
      </div>

      <p className="mt-3 min-h-[40px] text-[13px] leading-5 text-gray-600">
        {planLimits(plan).join(" · ")}
      </p>

      <Button
        type="button"
        variant={isCurrent || !plan.popular || disabled ? "outline" : "default"}
        className={cn(
          "mt-5 h-10 w-full rounded-lg text-[13px] font-medium",
          plan.popular && !isCurrent && !disabled &&
            "shadow-[0_1px_2px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.15)]",
          (isCurrent || disabled) && "border-gray-200 bg-gray-50 text-gray-400",
          !isCurrent && !plan.popular && !disabled &&
            "border-gray-300 text-gray-900 hover:border-gray-900 hover:bg-white",
        )}
        disabled={disabled && !isEnterprise}
        onClick={onSelect}
      >
        {busy ? "Updating…" : ctaLabel}
      </Button>

      <div className="mt-6 space-y-5 border-t border-dashed border-gray-200 pt-6">
        {plan.featureSections.map((section) => (
          <div key={section.title}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">
              {section.title}
            </p>
            <ul className="mt-3 space-y-2.5">
              {section.items.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-[13px] leading-5 text-gray-700"
                >
                  <span
                    className={cn(
                      "mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
                      FEATURED.check,
                    )}
                  >
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                  <span>{item}</span>
                </li>
              ))}
              {section.excluded?.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-[13px] leading-5 text-gray-400"
                >
                  <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-gray-100">
                    <X className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                  <span className="line-through decoration-gray-300">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {plan.trialDays ? (
        <p className="mt-auto pt-6 text-xs text-gray-400">
          {plan.trialDays}-day free trial
        </p>
      ) : null}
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

  const perCredit = (pack: PricingAddon) =>
    pack.credits && pack.priceUsd
      ? `${((pack.priceUsd / pack.credits) * 100).toFixed(1)}¢ / credit`
      : null;

  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div
        role="radiogroup"
        aria-label="Choose credit pack"
        className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:p-5 lg:grid-cols-5"
      >
        {packs.map((pack, index) => {
          const active = index === selectedIndex;
          return (
            <button
              key={pack.lookupKey || pack.title}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelectIndex(index)}
              className={cn(
                "relative flex flex-col items-start rounded-xl border px-4 py-3.5 text-left transition-all duration-200",
                active
                  ? "border-transparent bg-white shadow-[0_0_0_1.5px_hsl(var(--primary)),0_8px_20px_-12px_color-mix(in_srgb,hsl(var(--primary))_60%,transparent)]"
                  : "border-gray-200 bg-gray-50/50 hover:border-gray-300 hover:bg-white",
              )}
            >
              {pack.popular ? (
                <span
                  className={cn(
                    "absolute -top-2 right-3 rounded-full px-2 py-px text-[10px] font-semibold",
                    FEATURED.badge,
                    "bg-white",
                  )}
                >
                  Popular
                </span>
              ) : null}
              <span className="text-[20px] font-semibold leading-none tracking-[-0.02em] text-gray-900">
                {pack.credits?.toLocaleString()}
              </span>
              <span className="mt-1 text-[11px] uppercase tracking-[0.08em] text-gray-400">
                credits
              </span>
              <span className="mt-3 text-sm font-medium text-gray-900">{pack.price}</span>
              <span className="text-[11px] text-gray-400">{perCredit(pack)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-4 border-t border-gray-100 bg-gray-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-gray-900">
            <span className="font-semibold">
              {selected.credits?.toLocaleString()} credits
            </span>{" "}
            for <span className="font-semibold">{selected.price}</span>
          </p>
          <p
            className={cn(
              "mt-0.5 text-xs",
              selected.footnote ? "text-emerald-700" : "text-gray-500",
            )}
          >
            {selected.footnote || selected.description}
          </p>
        </div>
        <Button
          type="button"
          className="h-10 w-full shrink-0 rounded-lg px-5 text-[13px] font-medium sm:w-auto sm:min-w-[150px]"
          disabled={!canBuy || buying || !selected.lookupKey}
          onClick={() => onBuy(selected)}
        >
          {buying ? "Redirecting…" : `Buy for ${selected.price}`}
        </Button>
      </div>
    </div>
  );
}

function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-5">
      <h2 className="text-lg font-semibold tracking-[-0.01em] text-gray-900">{title}</h2>
      {subtitle ? <p className="mt-1 text-sm text-gray-500">{subtitle}</p> : null}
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
  const isFreePlan =
    currentPlanId === "free" ||
    (billing?.entitlements?.plan_tier || billing?.plan_tier || "")
      .toLowerCase()
      .trim() === "free";
  const currentPlan =
    plansForSegment(segmentForPlanId(currentPlanId)).find(
      (p) => p.id === currentPlanId,
    ) ||
    plansForSegment("individual").find((p) => p.id === "solo") ||
    plansForSegment("team")[0];

  const billingPlanLabel = planLabelFromBilling(
    billing,
    currentPlan?.name || "Solo",
  );

  const [segment, setSegment] = useState<PlanSegment>("individual");
  const [region, setRegion] = useState<PriceRegion>("us");
  const [billingInterval, setBillingInterval] =
    useState<BillingInterval>("monthly");
  const [segmentSynced, setSegmentSynced] = useState(false);
  // Olai workspaces only see the Olai plans; the Teams tab is Pana Outbound.
  const isOlaiWorkspace =
    (billing?.plan_segment || "").toLowerCase() !== "team";

  useEffect(() => {
    if (segmentSynced || !billing) return;
    const fromApi = (billing.plan_segment || "").toLowerCase();
    if (fromApi === "individual" || fromApi === "team") {
      setSegment(fromApi);
      setSegmentSynced(true);
      return;
    }
    setSegment(segmentForPlanId(currentPlanId));
    setSegmentSynced(true);
  }, [billing, currentPlanId, segmentSynced]);

  const segmentPlans =
    segment === "individual"
      ? individualCheckoutPlans()
      : plansForSegment("team");
  const comparisonRows =
    segment === "individual"
      ? INDIVIDUAL_FEATURE_COMPARISON
      : TEAM_FEATURE_COMPARISON;
  const comparisonPlans =
    segment === "individual" ? olaiComparisonPlans() : segmentPlans;
  const showComparison = true;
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
    if (plan.id === "enterprise" || plan.salesCta) return plan.cta;
    if (plan.id === "free") return isFreePlan ? "Current plan" : "Free";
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
    // Olai Enterprise ("Contact us") goes to sales.
    if (plan.salesCta) {
      window.open(OLAI_SALES_URL, "_blank");
      return;
    }
    // Free is a downgrade: cancel from the billing portal.
    if (plan.id === "free") {
      if (!isFreePlan) goToBilling();
      return;
    }
    if (plan.comingSoon) return;
    if (!workspaceId) return;
    if (plan.id === currentPlanId && !pendingPlanChange && !isInTrial) return;

    const lookupKey = stripeLookupKeyForPlan(plan.id, region, billingInterval);
    if (!lookupKey) {
      goToBilling();
      return;
    }

    // Upgrading an existing subscription goes through Stripe Checkout (same
    // payment page as a first purchase); the backend cancels the old
    // subscription once the new one is paid. Downgrades / "keep current plan" /
    // ending a trial on the current plan stay in-app below.
    const isCheckoutUpgrade =
      hasActiveSubscription &&
      !isFreePlan &&
      plan.id !== currentPlanId &&
      planRank(plan.id) > planRank(currentPlanId);

    if (isCheckoutUpgrade) {
      if (!canManageBilling) {
        toast.error("Only workspace admins can change plans");
        return;
      }
      setChangingPlanId(plan.id);
      try {
        const res = await apiClient.createWorkspaceBillingCheckout(workspaceId, {
          lookup_key: lookupKey,
          return_path: `/events/${workspaceId}/settings/billing`,
          skip_trial: true,
          replace_subscription: true,
        });
        if (res?.checkout_url) {
          window.location.href = res.checkout_url;
          return;
        }
        toast.error(res?.error || "Could not start checkout");
      } catch (err: any) {
        toast.error(err?.message || "Could not start checkout");
      } finally {
        setChangingPlanId("");
      }
      return;
    }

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
        // No free trial: paid from day one (same as Pana Outbound).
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
        <div className="mx-auto w-full max-w-6xl px-8 py-10">
          <SettingsEntityPageHeader
            title="Plans"
            subtitle="Individual and Teams pricing that grows with your events."
          />

          {isLoading ? (
            <SectionLoader className="py-16" />
          ) : (
            <div className="space-y-12">
              <CurrentPlanCard
                plan={currentPlan}
                planLabel={billingPlanLabel || currentPlan.name}
                region={region}
                isInTrial={isInTrial}
                trialDaysLeft={trialDaysLeft}
                hasActiveSubscription={hasActiveSubscription}
                subscriptionStatus={subscriptionStatus}
                renewsAt={formatRenewDate(billing?.subscription_current_period_end)}
                seatCount={seatCount}
                onManage={goToBilling}
              />

              <section>
                <div
                  className={cn(
                    "mb-4 flex justify-center",
                    isOlaiWorkspace && "hidden",
                  )}
                >
                  <SegmentedControl
                    value={segment}
                    onChange={setSegment}
                    options={SEGMENT_TABS}
                  />
                </div>
                {segment === "individual" ? (
                  <div className="mb-6 flex flex-wrap items-center justify-center gap-3">
                    <SegmentedControl
                      value={billingInterval}
                      onChange={setBillingInterval}
                      options={[
                        { id: "monthly", label: "Monthly" },
                        { id: "yearly", label: "Yearly", hint: "2 months free" },
                      ]}
                    />
                    <SegmentedControl
                      value={region}
                      onChange={setRegion}
                      options={REGION_TABS}
                    />
                  </div>
                ) : null}
                <div
                  className={cn(
                    "grid items-stretch gap-5",
                    "sm:grid-cols-2 xl:grid-cols-4",
                  )}
                >
                  {segmentPlans.map((plan) => {
                    const isCurrent = plan.id === currentPlanId;
                    return (
                      <PlanCard
                        key={plan.id}
                        plan={plan}
                        region={segment === "individual" ? region : "us"}
                        interval={
                          segment === "individual" ? billingInterval : "monthly"
                        }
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
                {segment === "team" ? (
                  <p className="mt-4 text-center text-xs text-gray-400">
                    {hasActiveSubscription
                      ? "Upgrades apply immediately with Stripe proration. Downgrades take effect at period end."
                      : "Enterprise is custom — contact sales when you need it."}
                  </p>
                ) : null}
              </section>

              <section>
                <SectionHeading
                  title="Top up AI credits"
                  subtitle="One-time packs. Credits are added to your workspace balance after payment."
                />
                <CreditPackPicker
                  packs={CREDIT_PACKS}
                  selectedIndex={creditPackIndex}
                  onSelectIndex={setCreditPackIndex}
                  canBuy={canManageBilling}
                  buying={buyingCredits}
                  onBuy={handleBuyCreditPack}
                />
              </section>

              {showComparison ? (
              <section>
                <SectionHeading
                  title="Every feature, side by side"
                  subtitle={
                    segment === "individual"
                      ? "Free, Starter, Pro, Team and Enterprise."
                      : "Teams tiers from Professional through Enterprise."
                  }
                />

                <div className="overflow-x-auto rounded-2xl border border-gray-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                  <table className="w-full min-w-[760px] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-gray-200">
                        <th className="w-[28%] px-6 pb-5 pt-6 text-left align-bottom text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">
                          Compare plans
                        </th>
                        {comparisonPlans.map((plan) => {
                          const isCurrent = plan.id === currentPlanId;
                          return (
                            <th
                              key={plan.id}
                              className={cn(
                                "min-w-[120px] px-3 pb-5 pt-6 text-center align-bottom",
                                plan.popular && FEATURED.column,
                                plan.popular && "rounded-t-xl",
                              )}
                            >
                              {plan.popular ? (
                                <span
                                  className={cn(
                                    "mb-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold",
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
                              <p className="text-[15px] font-semibold tracking-[-0.01em] text-gray-900">
                                {plan.name}
                              </p>
                              <p className="mt-0.5 text-xs font-normal text-gray-400">
                                {formatPlanPrice(
                                  plan,
                                  segment === "individual" ? region : "us",
                                  segment === "individual" ? billingInterval : "monthly",
                                )}
                                {!plan.priceLabel && plan.monthlyPriceUsd
                                  ? segment === "individual" &&
                                    billingInterval === "yearly"
                                    ? "/yr"
                                    : "/mo"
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
                                    plan.id !== "enterprise") ||
                                  (plan.id === "free" && isFreePlan)
                                }
                                className={cn(
                                  "mt-4 h-8 w-full rounded-lg text-xs font-medium",
                                  isCurrent && "border-gray-200 bg-gray-50 text-gray-400",
                                  !isCurrent &&
                                    !plan.popular &&
                                    "border-gray-300 text-gray-900 hover:border-gray-900 hover:bg-white",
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
                                colSpan={comparisonPlans.length + 1}
                                className="border-t border-gray-100 px-6 pb-2 pt-7 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400"
                              >
                                {row.label}
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr
                            key={row.label}
                            className="group border-t border-gray-100/80 transition-colors hover:bg-gray-50/70"
                          >
                            <td
                              className={cn(
                                "px-6 py-3.5 text-[13px] text-gray-700",
                                row.indent && "pl-10",
                              )}
                            >
                              {row.label}
                            </td>
                            {comparisonPlans.map((plan) => (
                              <td
                                key={plan.id}
                                className={cn(
                                  "px-3 py-3.5 text-center",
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
              ) : null}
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
