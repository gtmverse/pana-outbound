export type BillingInterval = "monthly" | "yearly";
export type PriceRegion = "us" | "india";

export type PricingPlan = {
  id: string;
  name: string;
  description: string;
  /** USD monthly list price; null = free / custom / roadmap */
  monthlyPriceUsd: number | null;
  /** INR monthly list price when applicable */
  monthlyPriceInr: number | null;
  /** USD yearly list price when offered */
  yearlyPriceUsd?: number | null;
  /** INR yearly list price when offered */
  yearlyPriceInr?: number | null;
  priceLabel?: string;
  cta: string;
  popular?: boolean;
  /** Roadmap / not checkoutable yet */
  comingSoon?: boolean;
  seats: string;
  contacts: string;
  aiCredits: string;
  highlight: string[];
  featureSections: {
    title: string;
    items: string[];
    excluded?: string[];
  }[];
};

export type PricingAddon = {
  title: string;
  price: string;
  description: string;
  badge?: string;
  footnote?: string;
  /** Stripe price lookup_key for one-time purchase */
  lookupKey?: string;
  credits?: number;
  priceUsd?: number;
  popular?: boolean;
};

export type PlanCellValue = string | boolean;

export type ComparisonRow =
  | { type: "section"; label: string }
  | {
      type: "feature";
      label: string;
      values: Record<string, PlanCellValue>;
      indent?: boolean;
    };

export const TEAM_PLAN_IDS = [
  "professional",
  "business",
  "growth",
  "enterprise",
] as const;

/** Relative rank for upgrade vs scheduled downgrade CTAs. */
export function planRank(planId: string | null | undefined): number {
  const id = (planId || "").toLowerCase();
  const teamIdx = (TEAM_PLAN_IDS as readonly string[]).indexOf(id);
  if (teamIdx >= 0) return 100 + teamIdx * 100;
  return 0;
}

export const PRICING_PLANS: PricingPlan[] = [
  {
    id: "professional",
    name: "Professional",
    description: "For founders and small sales teams.",
    monthlyPriceUsd: 299,
    monthlyPriceInr: null,
    yearlyPriceUsd: 239,
    yearlyPriceInr: null,
    cta: "Choose Professional",
    seats: "5 users",
    contacts: "25,000 contacts",
    aiCredits: "5,000 AI credits/mo",
    highlight: ["5 users", "25k emails/mo", "25k contacts"],
    featureSections: [
      {
        title: "Limits",
        items: [
          "5 users · 25,000 contacts",
          "25,000 emails/mo · 5,000 Pana credits",
        ],
      },
      {
        title: "Included",
        items: [
          "AI agents: prospecting, outreach & replies",
          "Email sequences · LinkedIn · WhatsApp",
          "CRM integrations",
          "Pipeline & performance insights",
        ],
      },
    ],
  },
  {
    id: "business",
    name: "Business",
    description: "For growing sales teams.",
    monthlyPriceUsd: 699,
    monthlyPriceInr: null,
    yearlyPriceUsd: 559,
    yearlyPriceInr: null,
    cta: "Choose Business",
    popular: true,
    seats: "10 users",
    contacts: "100,000 contacts",
    aiCredits: "10,000 AI credits/mo",
    highlight: ["10 users", "100k emails/mo", "100k contacts"],
    featureSections: [
      {
        title: "Limits",
        items: [
          "10 users · 100,000 contacts",
          "100,000 emails/mo · 10,000 Pana credits",
        ],
      },
      {
        title: "Everything in Professional, plus",
        items: [
          "Higher volume contacts & email sends",
          "Priority support",
          "Standard CRM integrations at scale",
        ],
      },
    ],
  },
  {
    id: "growth",
    name: "Growth",
    description: "For scaling outbound programs.",
    monthlyPriceUsd: 999,
    monthlyPriceInr: null,
    yearlyPriceUsd: 799,
    yearlyPriceInr: null,
    cta: "Choose Growth",
    seats: "20 users",
    contacts: "250,000 contacts",
    aiCredits: "20,000 AI credits/mo",
    highlight: ["20 users", "250k emails/mo", "API access"],
    featureSections: [
      {
        title: "Limits",
        items: [
          "20 users · 250,000 contacts",
          "250,000 emails/mo · 20,000 Pana credits",
        ],
      },
      {
        title: "Everything in Business, plus",
        items: [
          "Advanced CRM integrations",
          "API / custom integrations",
          "Priority support at higher volume",
        ],
      },
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    description: "Custom limits, white-glove onboarding, and SLA.",
    monthlyPriceUsd: null,
    monthlyPriceInr: null,
    priceLabel: "Custom",
    cta: "Contact sales",
    comingSoon: true,
    seats: "Unlimited",
    contacts: "Unlimited",
    aiCredits: "Unlimited",
    highlight: ["Custom quote", "SSO", "Enterprise SLA"],
    featureSections: [
      {
        title: "Custom",
        items: [
          "Unlimited users, contacts & AI",
          "SSO · audit logs · white-glove onboarding",
          "Dedicated CSM · Enterprise SLA",
        ],
      },
    ],
  },
];

/** Team plans offered on the Plans page (every workspace is a team workspace). */
export const TEAM_PLANS: PricingPlan[] = PRICING_PLANS;

export const REGION_TABS = [
  { id: "us" as const, label: "US ($)" },
  { id: "india" as const, label: "India (₹)" },
];

/** One-time AI credit packs (global ladder; Stripe lookup_keys). */
export const CREDIT_PACKS: PricingAddon[] = [
  {
    title: "100 credits",
    price: "$5",
    priceUsd: 5,
    credits: 100,
    lookupKey: "addon_credits_100_usd",
    description: "Small top-up for a few enrichments.",
    badge: "Credits",
  },
  {
    title: "500 credits",
    price: "$19",
    priceUsd: 19,
    credits: 500,
    lookupKey: "addon_credits_500_usd",
    description: "Good for regular prospecting weeks.",
    badge: "Credits",
  },
  {
    title: "1,000 credits",
    price: "$29",
    priceUsd: 29,
    credits: 1000,
    lookupKey: "addon_credits_1000_usd",
    description: "Most popular one-time pack.",
    badge: "Credits",
    popular: true,
    footnote: "Best everyday value",
  },
  {
    title: "5,000 credits",
    price: "$129",
    priceUsd: 129,
    credits: 5000,
    lookupKey: "addon_credits_5000_usd",
    description: "Bulk pack for busy teams.",
    badge: "Credits",
    footnote: "Lowest $/credit",
  },
  {
    title: "10,000 credits",
    price: "$299",
    priceUsd: 299,
    credits: 10000,
    lookupKey: "addon_credits_10000_usd",
    description: "Large top-up for heavy usage months.",
    badge: "Credits",
  },
];

/** Team seat add-ons (purchase UI deferred). */
export const TEAM_ADDONS: PricingAddon[] = [
  {
    title: "Additional User",
    price: "$49 / $39 / $29",
    description:
      "Extra seat priced by base plan: Professional $49, Business $39, Growth $29 per user/mo.",
    badge: "Team",
    footnote: "Contact support to add seats",
  },
];

export const TEAM_FEATURE_COMPARISON: ComparisonRow[] = [
  { type: "section", label: "Pricing & limits" },
  {
    type: "feature",
    label: "Price",
    values: {
      professional: "$299/mo",
      business: "$699/mo",
      growth: "$999/mo",
      enterprise: "Custom",
    },
  },
  {
    type: "feature",
    label: "Annual (Save 20%)",
    values: {
      professional: "$239/mo",
      business: "$559/mo",
      growth: "$799/mo",
      enterprise: "Custom",
    },
  },
  {
    type: "feature",
    label: "Users included",
    values: {
      professional: "5",
      business: "10",
      growth: "20",
      enterprise: "Custom",
    },
  },
  {
    type: "feature",
    label: "Contacts",
    values: {
      professional: "25,000",
      business: "100,000",
      growth: "250,000",
      enterprise: "Custom",
    },
  },
  {
    type: "feature",
    label: "Emails / month",
    values: {
      professional: "25,000",
      business: "100,000",
      growth: "250,000",
      enterprise: "Custom",
    },
  },
  {
    type: "feature",
    label: "Pana credits / month",
    values: {
      professional: "5,000",
      business: "10,000",
      growth: "20,000",
      enterprise: "Custom",
    },
  },
  { type: "section", label: "Prospects & pipeline" },
  {
    type: "feature",
    label: "Contact assignment",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  { type: "section", label: "CRM & ops" },
  {
    type: "feature",
    label: "HubSpot / Salesforce / Pipedrive",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Team collaboration · tasks",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  { type: "section", label: "Campaigns & AI" },
  {
    type: "feature",
    label: "Sequences · email · LinkedIn · WhatsApp",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "AI meeting opportunities",
    values: {
      professional: "Basic",
      business: "Advanced",
      growth: "Premium",
      enterprise: "Unlimited",
    },
  },
  {
    type: "feature",
    label: "AI lead enrichment",
    values: {
      professional: "Limited",
      business: "Higher",
      growth: "High",
      enterprise: "Unlimited",
    },
  },
  {
    type: "feature",
    label: "AI follow-up assistant",
    values: {
      professional: "Basic",
      business: "Advanced",
      growth: "Premium",
      enterprise: "Unlimited",
    },
  },
  { type: "section", label: "Platform & support" },
  {
    type: "feature",
    label: "API access",
    values: {
      professional: false,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Webhooks",
    values: {
      professional: false,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "SSO",
    values: {
      professional: false,
      business: false,
      growth: "Optional",
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Audit logs",
    values: {
      professional: false,
      business: false,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Onboarding",
    values: {
      professional: "Shared",
      business: "Dedicated",
      growth: "Dedicated",
      enterprise: "White glove",
    },
  },
  {
    type: "feature",
    label: "Customer success",
    values: {
      professional: "Shared",
      business: "Dedicated",
      growth: "Dedicated",
      enterprise: "Dedicated",
    },
  },
  {
    type: "feature",
    label: "Support",
    values: {
      professional: "Standard",
      business: "Priority",
      growth: "Premium",
      enterprise: "Enterprise SLA",
    },
  },
];

export function formatPlanPrice(
  plan: PricingPlan,
  region: PriceRegion = "us",
  interval: BillingInterval = "monthly",
): string {
  if (plan.priceLabel) return plan.priceLabel;
  const yearly = interval === "yearly";
  if (region === "india") {
    const amount = yearly ? plan.yearlyPriceInr : plan.monthlyPriceInr;
    if (amount == null) {
      return plan.monthlyPriceUsd == null ? "Custom" : "—";
    }
    if (amount === 0) return "₹0";
    return `₹${amount.toLocaleString("en-IN")}`;
  }
  const amount = yearly ? plan.yearlyPriceUsd : plan.monthlyPriceUsd;
  if (amount == null) return "Custom";
  if (amount === 0) return "$0";
  return `$${amount.toLocaleString("en-US")}`;
}

/** @deprecated yearly note helper — kept for callers */
export function formatYearlyNote(_plan: PricingPlan): string | null {
  return null;
}

export function guessPlanIdFromLabel(label: string | null | undefined): string | null {
  const s = (label || "").toLowerCase().trim();
  if (!s) return null;
  if (s.includes("enterprise")) return "enterprise";
  if (s.includes("growth")) return "growth";
  if (s.includes("professional")) return "professional";
  if (s.includes("business")) return "business";
  return null;
}

/** Map Stripe lookup_key / price id to a UI plan id. */
export function guessPlanIdFromLookupKey(
  key: string | null | undefined,
): string | null {
  const s = (key || "").toLowerCase().trim();
  if (!s) return null;
  if (s.includes("enterprise")) return "enterprise";
  if (s.includes("growth")) return "growth";
  if (s.includes("professional")) return "professional";
  if (s.includes("business")) return "business";
  return null;
}

/**
 * Resolve the UI plan card id from workspace billing.
 * Prefer backend `plan_tier` / entitlements — never invent Team Business
 * just because the Stripe catalog list starts with it.
 */
export function planIdFromBilling(
  billing: {
    plan_tier?: string | null;
    plan_segment?: string | null;
    billing_price_id?: string | null;
    default_lookup_key?: string | null;
    plans?: Array<{
      lookup_key?: string;
      price_id?: string;
      label?: string;
    }> | null;
    entitlements?: { plan_tier?: string | null; label?: string | null } | null;
  } | null | undefined,
): string {
  const tier = (
    billing?.entitlements?.plan_tier ||
    billing?.plan_tier ||
    ""
  )
    .toLowerCase()
    .trim();

  if (tier) {
    if (tier.includes("enterprise")) return "enterprise";
    if (tier.includes("growth")) return "growth";
    if (tier.includes("professional")) return "professional";
    if (tier === "team_business" || tier === "business") return "business";
    // Do not map Free → Business — that made Plans show "Business"
    // while Billing correctly showed Free for unpaid workspaces.
    if (tier === "free") return "free";
  }

  const priceId = (billing?.billing_price_id || "").trim();
  if (priceId && billing?.plans?.length) {
    const match = billing.plans.find(
      (p) => p.lookup_key === priceId || p.price_id === priceId,
    );
    const fromMatch =
      guessPlanIdFromLookupKey(match?.lookup_key) ||
      guessPlanIdFromLabel(match?.label);
    if (fromMatch) return fromMatch;
  }

  const fromPrice =
    guessPlanIdFromLookupKey(priceId) ||
    guessPlanIdFromLookupKey(billing?.default_lookup_key);
  if (fromPrice) return fromPrice;

  const fromEntitlementLabel = guessPlanIdFromLabel(billing?.entitlements?.label);
  if (fromEntitlementLabel) return fromEntitlementLabel;

  return "business";
}

/** Display label for the current plan card. */
export function planLabelFromBilling(
  billing: {
    plan_tier?: string | null;
    plan_segment?: string | null;
    billing_price_id?: string | null;
    default_lookup_key?: string | null;
    subscription_status?: string | null;
    plans?: Array<{
      lookup_key?: string;
      price_id?: string;
      label?: string;
    }> | null;
    entitlements?: {
      plan_tier?: string | null;
      label?: string | null;
    } | null;
  } | null | undefined,
  fallbackName: string,
): string {
  const entitlementLabel = (billing?.entitlements?.label || "").trim();
  const tier = (
    billing?.entitlements?.plan_tier ||
    billing?.plan_tier ||
    ""
  )
    .toLowerCase()
    .trim();
  const status = (billing?.subscription_status || "").toLowerCase().trim();
  const terminal =
    status === "canceled" ||
    status === "cancelled" ||
    status === "unpaid" ||
    status === "incomplete_expired";
  if (tier === "free" || entitlementLabel.toLowerCase() === "free" || terminal) {
    return "Free";
  }

  // Prefer workspace plan tier (same source as Plans page) — never the
  // Stripe catalog default_lookup_key, which is often Team Business.
  const planId = planIdFromBilling(billing);
  if (planId === "free") return "Free";
  const fromCatalog = PRICING_PLANS.find((p) => p.id === planId)?.name?.trim();
  if (fromCatalog) return fromCatalog;
  if (entitlementLabel) return entitlementLabel;

  const priceId = (billing?.billing_price_id || "").trim();
  if (priceId && billing?.plans?.length) {
    const match = billing.plans.find(
      (p) => p.lookup_key === priceId || p.price_id === priceId,
    );
    const label = (match?.label || "").trim();
    if (label) return label;
  }

  return fallbackName;
}

/**
 * Stripe lookup_key for a catalog plan + region + billing interval.
 */
export function stripeLookupKeyForPlan(
  planId: string,
  region: PriceRegion = "us",
  interval: BillingInterval = "monthly",
): string | null {
  const map: Record<string, string> = {
    professional: "team_professional_usd_monthly",
    business: "team_business_usd_monthly",
    growth: "team_growth_usd_monthly",
  };
  return map[planId] || null;
}

export const PUBLIC_PRICING_URL = "https://www.pana.space/pricing";
