"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  CalendarDays,
  Coins,
  CreditCard,
  FormInput,
  Lock,
  Plus,
  Share2,
  Smartphone,
  ScanLine,
  BarChart3,
  Layers,
  Timer,
  Zap,
  Pencil,
  ArrowLeft,
  ArrowRight,
  Loader2,
} from "lucide-react";
import toast from "react-hot-toast";
import EmbeddedCheckoutModal from "@/components/billing/EmbeddedCheckoutModal";
import apiClient from "@/lib/apiClient";
import {
  individualCheckoutPlans,
  stripeLookupKeyForPlan,
  type BillingInterval,
  type PriceRegion,
  type PricingPlan,
} from "@/lib/pricingPlans";
import { cn } from "@/lib/utils";

type Props = {
  workspaceId: string | null;
  region?: PriceRegion;
  loading?: boolean;
  checkoutHint?: string | null;
  onBack?: () => void;
};

type EmbeddedSession = {
  clientSecret: string;
  publishableKey: string;
  planName: string;
};

const FEATURES = [
  {
    title: "Make a card for every way you connect, in minutes",
    description: "Design unlimited digital business cards",
    icon: CreditCard,
    iconClass: "text-[#E85D4C] bg-[#FDECE9]",
  },
  {
    title: "Lead form on your card",
    description: "Let people share their details back with one tap.",
    icon: FormInput,
    iconClass: "text-[#3B82F6] bg-[#EBF2FF]",
  },
  {
    title: "Share it anywhere",
    description: "Send your card by QR code or link. No app needed to view it.",
    icon: Share2,
    iconClass: "text-[#8B5CF6] bg-[#F3EEFF]",
  },
  {
    title: "Unlimited custom properties",
    description: "Save the details that matter to you on every contact.",
    icon: Layers,
    iconClass: "text-[#D4A017] bg-[#FFF6DB]",
  },
  {
    title: "Universal scanner",
    description: "Scan business cards, badges and QR codes in under 3 seconds.",
    icon: ScanLine,
    iconClass: "text-[#2563EB] bg-[#E8F0FE]",
  },
  {
    title: "Event expense tracking",
    description: "Keep what you spend tied to each event you attend.",
    icon: Timer,
    iconClass: "text-[#7C3AED] bg-[#F1EBFF]",
  },
  {
    title: "Meeting booking",
    description: "Book time with Google Calendar while the conversation is fresh.",
    icon: CalendarDays,
    iconClass: "text-[#16A34A] bg-[#E8F8EE]",
  },
  {
    title: "Web, iOS and Android",
    description: "Capture and follow up from any device, even offline.",
    icon: Smartphone,
    iconClass: "text-[#DC2626] bg-[#FDECEC]",
  },
  {
    title: "Follow-ups and reminders",
    description: "Get reminded when it's time to reconnect.",
    icon: Bell,
    iconClass: "text-[#CA8A04] bg-[#FFF7DB]",
  },
  {
    title: "Reports and insights",
    description:
      "See your contacts, follow-ups, meetings and card engagement in one place.",
    icon: BarChart3,
    iconClass: "text-[#2563EB] bg-[#EAF2FF]",
  },
] as const;

const TERMS_URL = "https://www.pana.space/events/terms-and-conditions";
const PRIVACY_URL = "https://www.pana.space/events/privacy-policy";
const PRICING_URL = "https://www.pana.space/events/pricing";

function planAmount(
  plan: PricingPlan,
  region: PriceRegion,
  interval: BillingInterval,
): number | null {
  if (region === "india") {
    return interval === "yearly"
      ? (plan.yearlyPriceInr ?? null)
      : (plan.monthlyPriceInr ?? null);
  }
  return interval === "yearly"
    ? (plan.yearlyPriceUsd ?? null)
    : (plan.monthlyPriceUsd ?? null);
}

function formatMoney(
  amount: number | null,
  region: PriceRegion,
  { withCents = true }: { withCents?: boolean } = {},
): string {
  if (amount == null) return "—";
  if (region === "india") {
    return withCents
      ? `₹${amount.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
      : `₹${amount.toLocaleString("en-IN")}`;
  }
  return withCents
    ? `$${amount.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
    : `$${amount.toLocaleString("en-US")}`;
}

function detectPriceRegion(): PriceRegion {
  if (typeof window === "undefined") return "us";
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") return "india";
    const locales = navigator.languages?.length
      ? navigator.languages
      : [navigator.language];
    if (locales.some((locale) => /[-_]IN$/i.test(locale || ""))) return "india";
  } catch {
    return "us";
  }
  return "us";
}

function creditsLabel(plan: PricingPlan | undefined): string {
  const raw = plan?.aiCredits || "100 AI credits/mo";
  const match = String(raw).match(/(\d[\d,]*)/);
  const n = match?.[1] || "100";
  return `${n} monthly credits`;
}

const ONBOARDING_VIDEO_EMBED =
  "https://www.youtube-nocookie.com/embed/CJn4DUN7Mkg?rel=0&modestbranding=1&hd=1&vq=hd1080";

function creditsCount(plan: PricingPlan | undefined): string {
  const raw = plan?.aiCredits || "100 AI credits/mo";
  const match = String(raw).match(/(\d[\d,]*)/);
  return match?.[1] || "100";
}

export default function IndividualPlanPaywall({
  workspaceId,
  region: regionProp,
  loading = false,
  checkoutHint = null,
  onBack,
}: Props) {
  const plan = individualCheckoutPlans()[0] as PricingPlan | undefined;
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [submitting, setSubmitting] = useState(false);
  const [embedded, setEmbedded] = useState<EmbeddedSession | null>(null);
  const [detectedRegion, setDetectedRegion] = useState<PriceRegion>("us");

  useEffect(() => {
    setDetectedRegion(detectPriceRegion());
  }, []);

  const region = regionProp ?? detectedRegion;

  const amount = plan ? planAmount(plan, region, interval) : null;
  const periodTiny = interval === "yearly" ? "/ year" : "/ month";
  const monthlyAmount = plan ? planAmount(plan, region, "monthly") : null;
  const yearlyAmount = plan ? planAmount(plan, region, "yearly") : null;

  const saveMonths =
    monthlyAmount != null &&
      yearlyAmount != null &&
      monthlyAmount > 0 &&
      yearlyAmount > 0
      ? Math.max(0, Math.round(12 - yearlyAmount / monthlyAmount))
      : 0;
  const savePct =
    monthlyAmount != null &&
      yearlyAmount != null &&
      monthlyAmount > 0 &&
      yearlyAmount > 0
      ? Math.round((1 - yearlyAmount / (monthlyAmount * 12)) * 100)
      : 0;
  const yearlyListAmount =
    monthlyAmount != null ? monthlyAmount * 12 : null;

  const legalCopy = useMemo(() => {
    return (
      <>
        By continuing, you agree to our{" "}
        <a
          href={TERMS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:opacity-80"
        >
          Terms of Service
        </a>{" "}
        and{" "}
        <a
          href={PRIVACY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:opacity-80"
        >
          Privacy Policy
        </a>
        . Your subscription renews at the current plan price until you cancel.
      </>
    );
  }, []);

  const startCheckout = async () => {
    if (!plan) {
      toast.error("Solo plan is not available.");
      return;
    }
    if (!workspaceId) {
      toast.error("Workspace not ready yet. Refresh and try again.");
      return;
    }
    const lookupKey = stripeLookupKeyForPlan(plan.id, region, interval);
    if (!lookupKey) {
      toast.error("This plan is not available for checkout.");
      return;
    }
    try {
      setSubmitting(true);
      const res = await apiClient.createWorkspaceBillingCheckout(workspaceId, {
        lookup_key: lookupKey,
        return_path: "/onboarding",
        // No free trial: paid from day one (same as Pana Outbound).
        skip_trial: true,
        ui_mode: "embedded",
      });
      if (res?.client_secret && res?.publishable_key) {
        setEmbedded({
          clientSecret: String(res.client_secret),
          publishableKey: String(res.publishable_key),
          planName: `${plan.name} (${interval === "yearly" ? "yearly" : "monthly"})`,
        });
        return;
      }
      if (res?.checkout_url) {
        window.location.href = res.checkout_url;
        return;
      }
      toast.error(res?.error || "Could not start checkout");
    } catch (err: any) {
      toast.error(
        err?.message ||
        err?.error ||
        "Billing is not available. Try again later.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-full bg-[#FFF9F6] font-poppins text-[#1A1A1A] overflow-hidden">
      {/* Ambient soft peach/orange gradient blur accents from Image #2 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="absolute -left-20 -top-10 h-[500px] w-[500px] rounded-full opacity-60 blur-[100px]"
          style={{
            background:
              "radial-gradient(circle, #FFE4D6 0%, #FFF1E8 55%, transparent 75%)",
          }}
        />
        <div
          className="absolute -right-20 top-20 h-[550px] w-[550px] rounded-full opacity-45 blur-[120px]"
          style={{
            background:
              "radial-gradient(circle, #FFE8DB 0%, #FFF7F2 60%, transparent 80%)",
          }}
        />
        <div
          className="absolute left-1/3 bottom-0 h-[450px] w-[450px] rounded-full opacity-35 blur-[110px]"
          style={{
            background:
              "radial-gradient(circle, #FFE5D8 0%, #FFF9F6 65%, transparent 85%)",
          }}
        />
      </div>

      <div className="relative z-10 mx-auto max-w-[1280px] px-4 pb-8 pt-5 sm:px-6 lg:px-8 lg:pt-7">
        <div className="mb-6 flex items-center justify-between gap-4 lg:mb-8">
          <img
            src="/images/pana-olai-black.svg"
            alt="Pana Olai"
            className="h-8 w-auto object-contain sm:h-9"
          />
          <div className="flex items-center gap-4">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                disabled={submitting || loading || Boolean(embedded)}
                className="inline-flex items-center gap-1.5 text-sm text-black/55 transition-colors hover:text-black disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>
                  Back<span className="hidden sm:inline"> to step 1</span>
                </span>
              </button>
            ) : null}
            <span className="inline-flex h-[30px] items-center gap-2 rounded-full border border-[#E56339] bg-[#E56339] px-3.5 text-[12px] font-medium text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />
              Onboarding Step 2 of 2:{" "}
              <span className="font-semibold">Activate Plan</span>
            </span>
          </div>
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(420px,560px)] lg:gap-10 xl:gap-14">
          {/* Left: headline + features */}
          <div className="min-w-0">
            <h1 className="max-w-[12ch] text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-[#2B2B2B] sm:text-[52px] lg:text-[58px]">
              Start building your{" "}
              <span className="bg-gradient-to-r from-[#FF5B37] to-[#F59E0B] bg-clip-text text-transparent">
                Network
              </span>
            </h1>
            <p className="mt-3 text-[22px] font-semibold tracking-[-0.02em] text-[#80613B] sm:text-[26px]">
              Starts at {formatMoney(monthlyAmount, region, { withCents: false })}.
              Cancel anytime!
            </p>

            {checkoutHint ? (
              <p className="mt-4 rounded-xl border border-[#F5E6A8] bg-[#FFF8DC] px-3 py-2 text-[13px] font-medium text-[#7A5C00]">
                {checkoutHint}
              </p>
            ) : null}

            <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <div
                    key={feature.title}
                    className="rounded-2xl border border-[#F0F1F3] bg-white px-4 py-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
                  >
                    <div
                      className={cn(
                        "mb-3 flex h-9 w-9 items-center justify-center rounded-full",
                        feature.iconClass,
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
                    </div>
                    <h3 className="text-[14px] font-semibold leading-snug text-[#222]">
                      {feature.title}
                    </h3>
                    <p className="mt-1 text-[12px] leading-relaxed text-black/45">
                      {feature.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: checkout + how it works */}
          <aside className="flex w-full flex-col gap-4 lg:sticky lg:top-6">
            <div className="rounded-[28px] border border-black/[0.08] bg-white p-6 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.08),0_1px_3px_rgba(0,0,0,0.04)] sm:p-7">
              {/* Billing interval toggle */}
              <div className="grid grid-cols-2 items-stretch gap-1.5 rounded-2xl bg-[#F4F4F6] p-1.5 ring-1 ring-black/[0.04]">
                <button
                  type="button"
                  onClick={() => setInterval("monthly")}
                  className={cn(
                    "flex min-h-[72px] flex-col items-center justify-center rounded-xl px-3 py-2 text-center transition-all duration-150",
                    interval === "monthly"
                      ? "bg-white shadow-[0_2px_8px_rgba(229,99,57,0.1),0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-[#E56339]/30"
                      : "text-neutral-500 hover:text-neutral-800 hover:bg-white/40",
                  )}
                >
                  <div
                    className={cn(
                      "text-[13px] font-semibold leading-tight",
                      interval === "monthly" ? "text-[#E56339]" : "text-neutral-700",
                    )}
                  >
                    Monthly
                  </div>
                  <div
                    className={cn(
                      "mt-1 text-[12px] leading-tight",
                      interval === "monthly"
                        ? "font-medium text-[#E56339]"
                        : "text-neutral-500",
                    )}
                  >
                    {formatMoney(monthlyAmount, region, { withCents: false })}
                    /month
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setInterval("yearly")}
                  className={cn(
                    "flex min-h-[72px] flex-col items-center justify-center rounded-xl px-2.5 py-2 text-center transition-all duration-150 sm:px-3",
                    interval === "yearly"
                      ? "bg-white shadow-[0_2px_8px_rgba(229,99,57,0.1),0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-[#E56339]/30"
                      : "text-neutral-500 hover:text-neutral-800 hover:bg-white/40",
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "text-[13px] font-semibold leading-tight",
                        interval === "yearly" ? "text-[#E56339]" : "text-neutral-700",
                      )}
                    >
                      Yearly
                    </span>
                    {saveMonths > 0 ? (
                      <span className="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-600/20">
                        Save {saveMonths} mo
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 flex items-center justify-center gap-1.5 text-[12px] leading-tight">
                    {yearlyListAmount != null ? (
                      <span className="text-[11px] text-neutral-400 line-through">
                        {formatMoney(yearlyListAmount, region, {
                          withCents: false,
                        })}
                      </span>
                    ) : null}
                    <span
                      className={cn(
                        "font-semibold",
                        interval === "yearly" ? "text-[#E56339]" : "text-neutral-800",
                      )}
                    >
                      {formatMoney(yearlyAmount, region, { withCents: false })}
                      /yr
                    </span>
                    {savePct > 0 ? (
                      <span className="text-[10px] font-semibold text-emerald-600">
                        (-{savePct}%)
                      </span>
                    ) : null}
                  </div>
                </button>
              </div>

              {/* Order summary */}
              <div className="mt-6">
                <div className="mb-3.5 flex items-center justify-between gap-3 border-b border-neutral-100 pb-2.5">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400">
                    Order summary
                  </h2>
                  {onBack ? (
                    <button
                      type="button"
                      onClick={onBack}
                      disabled={submitting || loading || Boolean(embedded)}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[#E56339] hover:text-[#c94d25] hover:bg-[#FFF2EB] transition-colors disabled:opacity-40"
                    >
                      <Pencil className="h-2.5 w-2.5" />
                      Edit
                    </button>
                  ) : null}
                </div>

                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFF2EB] to-[#FFE5D6] text-[14px] font-bold text-[#E56339] shadow-sm ring-1 ring-[#E56339]/15">
                        P
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-neutral-900">
                          Pana Olai {plan?.name || "Solo"}
                        </div>
                        <div className="text-[11.5px] text-neutral-500">
                          Every Olai feature included
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[13px] font-semibold text-neutral-900 tabular-nums">
                      {formatMoney(amount, region)} {periodTiny}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFF2EB] to-[#FFE5D6] text-[#E56339] shadow-sm ring-1 ring-[#E56339]/15">
                        <Coins className="h-4.5 w-4.5" strokeWidth={2} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-neutral-900">
                          {creditsLabel(plan)}
                        </div>
                        <div className="text-[11.5px] text-neutral-500">
                          Refreshed every billing cycle
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-600/20">
                      Included
                    </span>
                  </div>
                </div>

                {/* Total due card */}
                <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-neutral-200/70 bg-gradient-to-b from-[#FAFAFA] to-[#F5F5F7] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-500">
                      Total due today
                    </div>
                    <p className="mt-0.5 text-[12px] text-neutral-500">
                      Renews {interval === "yearly" ? "annually" : "monthly"} · Cancel anytime
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-[26px] font-bold tracking-tight text-neutral-900 tabular-nums leading-none">
                      {formatMoney(amount, region)}
                    </div>
                    <span className="mt-1 block text-[11px] font-medium text-neutral-400">
                      {interval === "yearly" ? "/year" : "/month"}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={!plan || submitting || loading || !workspaceId}
                onClick={() => void startCheckout()}
                className="group relative mt-5 flex h-14 w-full items-center overflow-hidden rounded-full bg-white shadow-[0_4px_16px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.08] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-6px_rgba(229,99,57,0.45)] active:translate-y-0 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-[0_4px_16px_rgba(0,0,0,0.06)]"
              >
                {/* Expanding orange background */}
                <span
                  aria-hidden
                  className={cn(
                    "absolute inset-y-0 left-0 bg-gradient-to-r from-[#FF5722] via-[#E56339] to-[#EA580C] transition-all duration-300 ease-out",
                    submitting ? "w-full" : "w-[34%] group-hover:w-full",
                  )}
                />

                {/* Left circular icon badge */}
                <div className="relative z-10 flex w-[34%] items-center justify-center shrink-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/25 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)] backdrop-blur-xs transition-transform duration-300 ease-out group-hover:scale-105">
                    {submitting ? (
                      <Loader2 className="h-5 w-5 animate-spin text-white" />
                    ) : (
                      <ArrowRight
                        className="h-5 w-5 text-white transition-transform duration-300 ease-out group-hover:translate-x-1"
                        strokeWidth={2.4}
                      />
                    )}
                  </div>
                </div>

                {/* Button text */}
                <span
                  className={cn(
                    "relative z-10 flex flex-1 items-center justify-center pr-4 text-[15px] font-semibold tracking-[-0.01em] transition-colors duration-300 sm:pr-6 sm:text-[16px]",
                    submitting
                      ? "text-white"
                      : "text-neutral-900 group-hover:text-white",
                  )}
                >
                  {submitting
                    ? "Opening Stripe…"
                    : amount != null
                      ? `Start for ${formatMoney(amount, region, { withCents: false })}`
                      : "Pay now"}
                </span>
              </button>

              <div className="mt-3.5 flex items-center justify-center gap-1.5 text-[12px] text-neutral-500">
                <Lock className="h-3.5 w-3.5 text-neutral-400" />
                <span>
                  Guaranteed safe checkout via{" "}
                  <span className="font-semibold text-neutral-800">Stripe</span>
                </span>
              </div>

              <p className="mt-3.5 text-center text-[10.5px] leading-relaxed text-neutral-400">
                {legalCopy}
              </p>
            </div>

            <div className="overflow-hidden rounded-[22px] bg-white shadow-[0_8px_30px_rgba(0,0,0,0.05)]">
              <div className="relative aspect-video bg-black m-4 overflow-hidden rounded-2xl">
                <iframe
                  className="absolute inset-0 h-full w-full"
                  src={ONBOARDING_VIDEO_EMBED}
                  title="See how Olai works"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
              <div className="px-5 py-4">
                <h2 className="text-[15px] font-semibold text-[#222]">
                  See how Olai works
                </h2>
                <p className="mt-2 text-[10px] leading-relaxed text-black/35">
                  Create your card, share it, capture who you meet and follow
                  up, in under two minutes.
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Credits footer */}
      {/* <div className="mx-auto max-w-[1280px] px-4 pb-8 sm:px-6 lg:px-8">
        <div className="grid overflow-hidden rounded-2xl border border-[#F0F1F3] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] lg:grid-cols-3">
          <div className="flex items-start gap-3 px-5 py-5 sm:px-6">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF1E8] text-[#F08A62]">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[14px] font-semibold leading-snug text-[#222]">
                {creditsCount(plan)} credits every month for scanning,
                enrichment and AI tools.
              </p>
              <a
                href={PRICING_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-block text-[12px] font-medium text-[#F0734A] hover:underline"
              >
                How credits work →
              </a>
            </div>
          </div>
          <div className="relative flex items-start gap-3 border-t border-[#F0F1F3] px-5 py-5 lg:border-t-0 lg:px-6">
            <div
              className="absolute bottom-5 left-0 top-5 hidden w-px bg-[#E4E4E7] lg:block"
              aria-hidden
            />
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF1E8] text-[#F08A62]">
              <Plus className="h-4 w-4" strokeWidth={2.5} />
            </div>
            <div>
              <p className="text-[14px] font-semibold leading-snug text-[#222]">
                Running low?
              </p>
              <p className="mt-0.5 text-[12px] text-black/45">
                Add a credit pack anytime.
              </p>
              <a
                href={PRICING_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-block text-[12px] font-medium text-[#F0734A] hover:underline"
              >
                View credit packs →
              </a>
            </div>
          </div>
          <div className="relative flex items-start gap-3 border-t border-[#F0F1F3] px-5 py-5 lg:border-t-0 lg:px-6">
            <div
              className="absolute bottom-5 left-0 top-5 hidden w-px bg-[#E4E4E7] lg:block"
              aria-hidden
            />
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF1E8] text-[#F08A62]">
              <Plus className="h-4 w-4" strokeWidth={2.5} />
            </div>
            <div>
              <p className="text-[14px] font-semibold leading-snug text-[#222]">
                Running events for a team?
              </p>
              <p className="mt-0.5 text-[12px] text-black/45">
                Pana Outbound helps organizations plan, run and measure events.
              </p>
              <a
                href="https://www.pana.space/events"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-block text-[12px] font-medium text-[#F0734A] hover:underline"
              >
                Explore Pana Outbound →
              </a>
            </div>
          </div>
        </div>
      </div> */}

      {embedded ? (
        <EmbeddedCheckoutModal
          key={embedded.clientSecret}
          open
          clientSecret={embedded.clientSecret}
          publishableKey={embedded.publishableKey}
          planName={embedded.planName}
          onClose={() => setEmbedded(null)}
        />
      ) : null}
    </div>
  );
}
