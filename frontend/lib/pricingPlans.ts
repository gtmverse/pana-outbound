export type BillingInterval = "monthly" | "yearly";
export type PlanSegment = "individual" | "team";
export type PriceRegion = "us" | "india";

export type PricingPlan = {
  id: string;
  segment: PlanSegment;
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
  events: string;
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

export const INDIVIDUAL_PLAN_IDS = [
  "solo",
  "lite",
  "pro",
  "elite",
  "host",
] as const;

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
  const indivIdx = (INDIVIDUAL_PLAN_IDS as readonly string[]).indexOf(id);
  if (indivIdx >= 0) return 10 + indivIdx * 10;
  if (id === "free") return 0;
  return 0;
}

export const PRICING_PLANS: PricingPlan[] = [
  // —— Individual ——
  {
    id: "solo",
    segment: "individual",
    name: "Solo",
    description: "Get started with capture and a digital card.",
    monthlyPriceUsd: 1,
    monthlyPriceInr: 99,
    yearlyPriceUsd: 10,
    yearlyPriceInr: 990,
    cta: "Choose Solo",
    events: "Unlimited events",
    seats: "1 user",
    contacts: "Unlimited contacts",
    aiCredits: "100 AI credits/mo",
    highlight: ["Unlimited contacts", "Unlimited cards", "100 AI credits"],
    featureSections: [
      {
        title: "Included",
        items: [
          "1 user · unlimited contacts",
          "Unlimited digital business cards",
          "Card and badge scans use credits",
          "Follow-ups, reminders, and meeting booking",
          "100 AI credits/mo · enrichment uses credits",
        ],
        excluded: [
          "Offline capture & export",
          "Email sequences & campaigns",
          "CRM / team collaboration",
        ],
      },
    ],
  },
  {
    id: "lite",
    segment: "individual",
    name: "Lite",
    description: "Light capture and follow-up for solo operators.",
    monthlyPriceUsd: 6,
    monthlyPriceInr: 599,
    cta: "Choose Lite",
    events: "Unlimited events",
    seats: "1 user",
    contacts: "250 contacts",
    aiCredits: "100 AI credits/mo",
    highlight: ["Offline capture", "Instant follow-up", "100 AI credits"],
    featureSections: [
      {
        title: "Everything in Solo, plus",
        items: [
          "250 contacts · up to 50 badge scans",
          "Unlimited digital business cards",
          "Offline capture · export",
          "Follow-up reminders · instant follow-up email",
          "Basic email templates",
          "Limited AI enrichment · 100 AI credits/mo",
        ],
      },
    ],
  },
  {
    id: "pro",
    segment: "individual",
    name: "Pro",
    description: "Scheduling, pipeline, and stronger AI for power users.",
    monthlyPriceUsd: 19,
    monthlyPriceInr: 1499,
    cta: "Choose Pro",
    popular: true,
    events: "Unlimited events",
    seats: "1 user",
    contacts: "1,000 contacts",
    aiCredits: "500 AI credits/mo",
    highlight: ["Meeting booking", "Personal pipeline", "500 AI credits"],
    featureSections: [
      {
        title: "Everything in Lite, plus",
        items: [
          "1,000 contacts · up to 100 badge scans",
          "Unlimited digital cards",
          "Advanced tags & lists · advanced email templates",
          "1 personal calendar · meeting booking",
          "Personal pipeline",
          "AI enrichment · 500 AI credits/mo",
        ],
      },
    ],
  },
  {
    id: "elite",
    segment: "individual",
    name: "Elite",
    description: "Sequences, LinkedIn assist, and higher AI allowance.",
    monthlyPriceUsd: 49,
    monthlyPriceInr: 3999,
    cta: "Choose Elite",
    events: "Unlimited events",
    seats: "1 user",
    contacts: "1,000 contacts",
    aiCredits: "1,000 AI credits/mo",
    highlight: ["Email sequences", "LinkedIn assist", "1,000 AI credits"],
    featureSections: [
      {
        title: "Everything in Pro, plus",
        items: [
          "1,000 contacts",
          "Multiple personal calendars",
          "Email sequences · higher AI enrichment",
          "LinkedIn assistance",
          "1,000 AI credits/mo",
        ],
      },
    ],
  },
  {
    id: "host",
    segment: "individual",
    name: "Host",
    description: "Own-event hosting tools — roadmap tier.",
    monthlyPriceUsd: 99,
    monthlyPriceInr: null,
    priceLabel: "$99*",
    cta: "Coming soon",
    comingSoon: true,
    events: "Unlimited events",
    seats: "1 user",
    contacts: "1,000 contacts",
    aiCredits: "2,000 AI credits/mo",
    highlight: ["Create own events", "Landing pages", "Check-in (roadmap)"],
    featureSections: [
      {
        title: "Roadmap (Host only)",
        items: [
          "1,000 contacts · 2,000 AI credits/mo",
          "Create own events · landing pages",
          "Registration · attendee QR",
          "Check-in / check-out",
        ],
        excluded: [
          "CRM integration",
          "Team collaboration",
          "AI event discovery & signals",
        ],
      },
    ],
  },

  // —— Team ——
  {
    id: "professional",
    segment: "team",
    name: "Professional",
    description: "For individuals and small teams.",
    monthlyPriceUsd: 299,
    monthlyPriceInr: null,
    yearlyPriceUsd: 239,
    yearlyPriceInr: null,
    cta: "Choose Professional",
    events: "Unlimited sponsored events",
    seats: "5 users",
    contacts: "25,000 contacts",
    aiCredits: "5,000 AI credits/mo",
    highlight: ["5 users", "25k emails/mo", "500 registrations"],
    featureSections: [
      {
        title: "Limits",
        items: [
          "5 users · unlimited sponsored / exhibited events",
          "500 registrations (owned events) · 25,000 contacts",
          "25,000 emails/mo · 5,000 Pana credits",
        ],
      },
      {
        title: "Included",
        items: [
          "Registrations, activities, landing pages & forms",
          "Lead capture · badge & card scan",
          "CRM integrations · email outreach",
          "Event ROI & performance dashboard",
        ],
      },
    ],
  },
  {
    id: "business",
    segment: "team",
    name: "Business",
    description: "For growing event teams.",
    monthlyPriceUsd: 699,
    monthlyPriceInr: null,
    yearlyPriceUsd: 559,
    yearlyPriceInr: null,
    cta: "Choose Business",
    popular: true,
    events: "Unlimited sponsored events",
    seats: "10 users",
    contacts: "100,000 contacts",
    aiCredits: "10,000 AI credits/mo",
    highlight: ["10 users", "100k emails/mo", "500 registrations"],
    featureSections: [
      {
        title: "Limits",
        items: [
          "10 users · unlimited sponsored / exhibited events",
          "500 registrations (owned events) · 100,000 contacts",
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
    segment: "team",
    name: "Growth",
    description: "For scaling GTM and event programs.",
    monthlyPriceUsd: 999,
    monthlyPriceInr: null,
    yearlyPriceUsd: 799,
    yearlyPriceInr: null,
    cta: "Choose Growth",
    events: "Unlimited sponsored events",
    seats: "20 users",
    contacts: "250,000 contacts",
    aiCredits: "20,000 AI credits/mo",
    highlight: ["20 users", "250k emails/mo", "API access"],
    featureSections: [
      {
        title: "Limits",
        items: [
          "20 users · unlimited sponsored / exhibited events",
          "Unlimited registrations (owned events) · 250,000 contacts",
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
    segment: "team",
    name: "Enterprise",
    description: "Custom limits, white-glove onboarding, and SLA.",
    monthlyPriceUsd: null,
    monthlyPriceInr: null,
    priceLabel: "Custom",
    cta: "Contact sales",
    comingSoon: true,
    events: "Unlimited",
    seats: "Unlimited",
    contacts: "Unlimited",
    aiCredits: "Unlimited",
    highlight: ["Custom quote", "SSO", "Enterprise SLA"],
    featureSections: [
      {
        title: "Custom",
        items: [
          "Unlimited users, events, contacts & AI",
          "SSO · audit logs · white-glove onboarding",
          "Dedicated CSM · Enterprise SLA",
        ],
      },
    ],
  },
];

export function plansForSegment(segment: PlanSegment): PricingPlan[] {
  return PRICING_PLANS.filter((p) => p.segment === segment);
}

export const SEGMENT_TABS = [
  { id: "individual" as const, label: "Individual" },
  { id: "team" as const, label: "Teams" },
];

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
    description: "Small top-up for a few scans or enrichments.",
    badge: "Credits",
  },
  {
    title: "500 credits",
    price: "$19",
    priceUsd: 19,
    credits: 500,
    lookupKey: "addon_credits_500_usd",
    description: "Good for regular capture weeks.",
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
    description: "Bulk pack for busy events or teams.",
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

/** Team seat / event add-ons (purchase UI deferred). */
export const TEAM_ADDONS: PricingAddon[] = [
  {
    title: "Additional User",
    price: "$49 / $39 / $29",
    description:
      "Extra seat priced by base plan: Professional $49, Business $39, Growth $29 per user/mo.",
    badge: "Team",
    footnote: "Contact support to add seats",
  },
  {
    title: "Extra Event Workspace",
    price: "$39 / $29 / $19",
    description:
      "Additional event workspace: Professional $39, Business $29, Growth $19 per mo.",
    badge: "Team",
    footnote: "Contact support to add workspaces",
  },
];

export const INDIVIDUAL_ADDONS: PricingAddon[] = [...CREDIT_PACKS];

export const INDIVIDUAL_FEATURE_COMPARISON: ComparisonRow[] = [
  { type: "section", label: "Pricing & limits" },
  {
    type: "feature",
    label: "US / month",
    values: {
      solo: "$1",
      lite: "$6",
      pro: "$19",
      elite: "$49",
      host: "$99*",
    },
  },
  {
    type: "feature",
    label: "India / month",
    values: {
      solo: "₹99",
      lite: "₹599",
      pro: "₹1,499",
      elite: "₹3,999",
      host: "Roadmap*",
    },
  },
  {
    type: "feature",
    label: "Users",
    values: { solo: "1", lite: "1", pro: "1", elite: "1", host: "1" },
  },
  {
    type: "feature",
    label: "Contacts",
    values: {
      solo: "Unlimited",
      lite: "250",
      pro: "1,000",
      elite: "3,000",
      host: "10,000",
    },
  },
  {
    type: "feature",
    label: "Badge scans",
    values: {
      solo: "Credits",
      lite: "Up to 50",
      pro: "Up to 100",
      elite: "—",
      host: "—",
    },
  },
  {
    type: "feature",
    label: "Events",
    values: {
      solo: "Unlimited",
      lite: "Unlimited",
      pro: "Unlimited",
      elite: "Unlimited",
      host: "Unlimited",
    },
  },
  { type: "section", label: "Capture & organization" },
  {
    type: "feature",
    label: "Digital Bowl",
    values: { solo: true, lite: true, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Digital business cards",
    values: {
      solo: "Unlimited",
      lite: "Unlimited",
      pro: "Unlimited",
      elite: "Unlimited",
      host: "Unlimited",
    },
  },
  {
    type: "feature",
    label: "QR / badge capture",
    values: { solo: true, lite: true, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Business card scanner",
    values: { solo: true, lite: true, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Offline capture",
    values: { solo: false, lite: true, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Notes",
    values: { solo: true, lite: true, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Follow-up reminder",
    values: { solo: true, lite: true, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Tags & lists",
    values: {
      solo: "Basic",
      lite: "Basic",
      pro: "Advanced",
      elite: "Advanced",
      host: "Advanced",
    },
  },
  {
    type: "feature",
    label: "Export",
    values: { solo: false, lite: true, pro: true, elite: true, host: true },
  },
  { type: "section", label: "Follow-up & scheduling" },
  {
    type: "feature",
    label: "Instant follow-up email",
    values: { solo: false, lite: true, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Email templates",
    values: {
      solo: false,
      lite: "Basic",
      pro: "Advanced",
      elite: "Advanced",
      host: "Advanced",
    },
  },
  {
    type: "feature",
    label: "Personal calendar",
    values: {
      solo: "Unlimited",
      lite: false,
      pro: "1",
      elite: "Multiple",
      host: "Multiple",
    },
  },
  {
    type: "feature",
    label: "Meeting booking",
    values: { solo: true, lite: false, pro: true, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Personal pipeline",
    values: { solo: false, lite: false, pro: true, elite: true, host: true },
  },
  { type: "section", label: "AI & outreach" },
  {
    type: "feature",
    label: "AI enrichment",
    values: {
      solo: "Limited",
      lite: "Limited",
      pro: true,
      elite: "Higher",
      host: "Higher",
    },
  },
  {
    type: "feature",
    label: "Email sequences",
    values: { solo: false, lite: false, pro: false, elite: true, host: true },
  },
  {
    type: "feature",
    label: "Email sends",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: "5,000",
      host: "25,000",
    },
  },
  {
    type: "feature",
    label: "Mailboxes",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: "5",
      host: "10",
    },
  },
  {
    type: "feature",
    label: "LinkedIn assistance",
    values: { solo: false, lite: false, pro: false, elite: true, host: true },
  },
  {
    type: "feature",
    label: "AI credits / month",
    values: {
      solo: "100",
      lite: "100",
      pro: "500",
      elite: "1,000",
      host: "2,000",
    },
  },
  { type: "section", label: "Host — roadmap" },
  {
    type: "feature",
    label: "Create own events",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: "🚀",
    },
  },
  {
    type: "feature",
    label: "Event landing pages",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: "🚀",
    },
  },
  {
    type: "feature",
    label: "Registration",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: "🚀",
    },
  },
  {
    type: "feature",
    label: "Attendee QR",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: "🚀",
    },
  },
  {
    type: "feature",
    label: "Check-in / check-out",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: "🚀",
    },
  },
  { type: "section", label: "Not on individual tiers" },
  {
    type: "feature",
    label: "CRM integration",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: false,
    },
  },
  {
    type: "feature",
    label: "Team collaboration",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: false,
    },
  },
  {
    type: "feature",
    label: "AI event discovery",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: false,
    },
  },
  {
    type: "feature",
    label: "AI event signals",
    values: {
      solo: false,
      lite: false,
      pro: false,
      elite: false,
      host: false,
    },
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
    label: "Sponsored / exhibited events",
    values: {
      professional: "Unlimited",
      business: "Unlimited",
      growth: "Unlimited",
      enterprise: "Unlimited",
    },
  },
  {
    type: "feature",
    label: "Registrations (owned events)",
    values: {
      professional: "500",
      business: "500",
      growth: "Unlimited",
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
  { type: "section", label: "Capture & attendee management" },
  {
    type: "feature",
    label: "Badge / card / QR scanners",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Offline capture",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "QR tickets · check-in / out",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Attendee & lead qualification",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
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
  { type: "section", label: "CRM, pages & ops" },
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
    label: "Landing pages & registration forms",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Team collaboration · tasks · assets",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "Expense manager · ROI dashboard",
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
    label: "Campaign Hub · email · LinkedIn",
    values: {
      professional: true,
      business: true,
      growth: true,
      enterprise: true,
    },
  },
  {
    type: "feature",
    label: "AI event discovery",
    values: {
      professional: "Basic",
      business: "Advanced",
      growth: "Premium",
      enterprise: "Unlimited",
    },
  },
  {
    type: "feature",
    label: "AI event signals",
    values: {
      professional: "Basic",
      business: "Advanced",
      growth: "Premium",
      enterprise: "Unlimited",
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
  if (s.includes("host")) return "host";
  if (s.includes("elite")) return "elite";
  if (s.includes("pro")) return "pro";
  if (s.includes("lite")) return "lite";
  if (s.includes("solo") || s.includes("starter") || s.includes("free")) {
    return "solo";
  }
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
  if (s.includes("host")) return "host";
  if (s.includes("elite")) return "elite";
  if (s.includes("solo") || s.includes("starter") || s.includes("free")) {
    return "solo";
  }
  if (s.includes("lite")) return "lite";
  if (s.includes("individual_pro") || /(^|_)pro(_|$)/.test(s)) return "pro";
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
    if (tier.includes("host")) return "host";
    if (tier.includes("elite")) return "elite";
    if (tier.includes("lite")) return "lite";
    if (tier.includes("solo") || tier.includes("starter")) {
      return "solo";
    }
    // Do not map Free → Solo/Business — that made Plans show "Business"
    // while Billing correctly showed Free for unpaid workspaces.
    if (tier === "free") return "free";
    if (tier.includes("individual_pro") || tier === "pro") return "pro";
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

  const segment = (billing?.plan_segment || "").toLowerCase();
  if (segment === "individual") return "solo";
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

export function segmentForPlanId(planId: string): PlanSegment {
  if ((INDIVIDUAL_PLAN_IDS as readonly string[]).includes(planId)) {
    return "individual";
  }
  return "team";
}

/**
 * Stripe lookup_key for a catalog plan + region + billing interval.
 *
 * Solo uses multi-currency Prices (`individual_solo_usd_*`): one lookup key
 * per interval; Stripe presents USD/INR from Currencies on that Price.
 */
export function stripeLookupKeyForPlan(
  planId: string,
  region: PriceRegion = "us",
  interval: BillingInterval = "monthly",
): string | null {
  const currency = region === "india" ? "inr" : "usd";
  const period = interval === "yearly" ? "yearly" : "monthly";
  const map: Record<string, string> = {
    solo: `individual_solo_usd_${period}`,
    lite: `individual_lite_${currency}_monthly`,
    pro: `individual_pro_${currency}_monthly`,
    elite: `individual_elite_${currency}_monthly`,
    host: "individual_host_usd_monthly",
    professional: "team_professional_usd_monthly",
    business: "team_business_usd_monthly",
    growth: "team_growth_usd_monthly",
  };
  return map[planId] || null;
}

/** Plans offered for individual — Solo only (onboarding + settings). */
export function individualCheckoutPlans(): PricingPlan[] {
  return plansForSegment("individual").filter(
    (p) => !p.comingSoon && p.id === "solo",
  );
}

export const PUBLIC_PRICING_URL = "https://www.pana.space/events/pricing";
