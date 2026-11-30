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
  /** Free-trial days at checkout (none today; checkout always skips trials). */
  trialDays?: number;
  /** CTA opens sales (Contact us) instead of checkout. */
  salesCta?: boolean;
  /** Retired plan: shown only to workspaces still subscribed to it. */
  legacy?: boolean;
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

/**
 * Pana Olai plans (pricing sheet Nov 2026), cheapest first.
 * "solo" is the Starter plan: it keeps the `individual_solo` backend tier.
 */
export const OLAI_PLAN_IDS = [
  "free",
  "solo",
  "olai_pro",
  "olai_team",
  "olai_enterprise",
] as const;

/** Retired individual plans, still resolved for existing subscribers. */
export const LEGACY_INDIVIDUAL_PLAN_IDS = ["lite", "pro", "elite", "host"] as const;

export const INDIVIDUAL_PLAN_IDS = [
  ...OLAI_PLAN_IDS,
  ...LEGACY_INDIVIDUAL_PLAN_IDS,
] as const;

/** Where Enterprise "Contact us" goes. Override with NEXT_PUBLIC_OLAI_SALES_URL. */
export const OLAI_SALES_URL =
  process.env.NEXT_PUBLIC_OLAI_SALES_URL || "https://www.pana.space/events/pricing";

export const TEAM_PLAN_IDS = [
  "professional",
  "business",
  "growth",
  "enterprise",
] as const;

/** Same order as backend PLAN_TIER_RANK (apps/billing/entitlements/catalog.py). */
const PLAN_RANKS: Record<string, number> = {
  free: 0,
  solo: 10,
  lite: 20,
  pro: 30,
  elite: 40,
  host: 50,
  olai_pro: 60,
  olai_team: 70,
  olai_enterprise: 80,
};

/** Relative rank for upgrade vs scheduled downgrade CTAs. */
export function planRank(planId: string | null | undefined): number {
  const id = (planId || "").toLowerCase();
  const teamIdx = (TEAM_PLAN_IDS as readonly string[]).indexOf(id);
  if (teamIdx >= 0) return 100 + teamIdx * 100;
  return PLAN_RANKS[id] ?? 0;
}

export const PRICING_PLANS: PricingPlan[] = [
  // —— Pana Olai (pricing sheet Nov 2026) ——
  {
    id: "free",
    segment: "individual",
    name: "Free",
    description: "Try Pana Olai and share your card.",
    monthlyPriceUsd: 0,
    monthlyPriceInr: 0,
    yearlyPriceUsd: 0,
    yearlyPriceInr: 0,
    cta: "Get started free",
    events: "",
    seats: "1 user",
    contacts: "10 card scans/mo",
    aiCredits: "20 AI credits (first month)",
    highlight: ["Unlimited digital cards", "10 card scans/mo", "20 AI credits once"],
    featureSections: [
      {
        title: "Included",
        items: [
          "Unlimited digital cards & sharing (link, QR, NFC, email, SMS)",
          "Add to Apple / Google Wallet",
          "10 business card scans / month",
          "1 event badge scan with auto enrichment (uses AI credits)",
          "20 AI credits, first month only",
          "1 basic email signature & virtual background",
          "Notes & tags · card views & taps",
        ],
        excluded: [
          "Pana branding shown on card",
          "More event badge scans",
          "Import / export · calendar sync",
        ],
      },
    ],
  },
  {
    id: "solo",
    segment: "individual",
    name: "Starter",
    description: "Freelancers & solo professionals.",
    monthlyPriceUsd: 1,
    monthlyPriceInr: 99,
    yearlyPriceUsd: 10,
    yearlyPriceInr: 999,
    cta: "Choose Starter",
    events: "",
    seats: "1 user",
    contacts: "100 card scans/mo",
    aiCredits: "100 AI credits/mo",
    highlight: ["Pana branding removed", "Calendar sync", "Import / export"],
    featureSections: [
      {
        title: "Everything in Free, plus",
        items: [
          "100 business card scans / month",
          "100 AI credits / month · buy top-ups",
          "Event badge scanning (uses AI credits)",
          "Pana branding removed · custom card design & branded QR",
          "Lead capture form on card",
          "Google & Outlook calendar sync",
          "Contact import & export",
        ],
      },
    ],
  },
  {
    id: "olai_pro",
    segment: "individual",
    name: "Pro",
    description: "Sales reps & eventgoers.",
    monthlyPriceUsd: 6,
    monthlyPriceInr: 499,
    yearlyPriceUsd: 60,
    yearlyPriceInr: 4999,
    cta: "Choose Pro",
    popular: true,
    events: "",
    seats: "1 user",
    contacts: "Unlimited card scans",
    aiCredits: "200 AI credits/mo",
    highlight: ["Unlimited card scans", "200 AI credits", "Lead analytics"],
    featureSections: [
      {
        title: "Everything in Starter, plus",
        items: [
          "Unlimited business card scans",
          "200 AI credits / month",
          "Lead source & event analytics",
          "Priority support",
        ],
      },
    ],
  },
  {
    id: "olai_team",
    segment: "individual",
    name: "Team",
    description: "Sales & event teams.",
    monthlyPriceUsd: 10,
    monthlyPriceInr: 999,
    yearlyPriceUsd: 100,
    yearlyPriceInr: 9999,
    cta: "Choose Team",
    events: "",
    seats: "3 users",
    contacts: "Unlimited card scans",
    aiCredits: "250 shared AI credits/mo",
    highlight: ["CRM sync", "Calendly & HubSpot Meetings", "Admin & team access"],
    featureSections: [
      {
        title: "Everything in Pro, plus",
        items: [
          "3 users · 250 AI credits / month, shared · unused credits roll over",
          "CRM sync (HubSpot, Salesforce, Zoho)",
          "Calendly · HubSpot Meetings · Zapier / webhooks",
          "Team roles · admin dashboard · shared contacts",
          "Admin card templates · bulk card creation",
          "Team performance dashboard · dedicated onboarding",
        ],
      },
    ],
  },
  {
    id: "olai_enterprise",
    segment: "individual",
    name: "Enterprise",
    description: "Organisations with 3+ users needing custom terms.",
    monthlyPriceUsd: null,
    monthlyPriceInr: null,
    yearlyPriceUsd: null,
    yearlyPriceInr: null,
    priceLabel: "Custom",
    cta: "Contact us",
    salesCta: true,
    events: "",
    seats: "3+ users",
    contacts: "Unlimited card & badge scans",
    aiCredits: "Custom AI credits",
    highlight: ["Unlimited badge scans", "Dedicated CSM", "Invoice billing"],
    featureSections: [
      {
        title: "Everything in Team, plus",
        items: [
          "Unlimited event badge scans",
          "Higher AI credit volume",
          "Dedicated Customer Success Manager",
          "Custom reporting",
          "Custom contract · volume pricing · invoice / bank transfer",
        ],
      },
    ],
  },
  // —— Legacy individual plans (no longer sold; kept for current subscribers) ——
  {
    id: "lite",
    legacy: true,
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
    legacy: true,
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
    legacy: true,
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
    legacy: true,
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

/** Pana Olai plan comparison — every row of the pricing sheet (Nov 2026). */
export const INDIVIDUAL_FEATURE_COMPARISON: ComparisonRow[] = [
  { type: "section", label: "Pricing" },
  { type: "feature", label: "Price / month (₹)", values: { free: "₹0", solo: "₹99", olai_pro: "₹499", olai_team: "₹999", olai_enterprise: "Custom" } },
  { type: "feature", label: "Price / year (₹)", values: { free: "₹0", solo: "₹990", olai_pro: "₹4,990", olai_team: "₹9,990", olai_enterprise: "Custom quote" } },
  { type: "feature", label: "Price / month (USD)", values: { free: "$0", solo: "$1", olai_pro: "$6", olai_team: "$10", olai_enterprise: "Custom quote" } },
  { type: "feature", label: "Price / year (USD)", values: { free: "$0", solo: "$10", olai_pro: "$60", olai_team: "$100", olai_enterprise: "Custom quote" } },
  { type: "feature", label: "Users", values: { free: "1", solo: "1", olai_pro: "1", olai_team: "3", olai_enterprise: "3+" } },
  { type: "section", label: "Digital business cards" },
  { type: "feature", label: "Digital business cards", values: { free: "Unlimited", solo: "Unlimited", olai_pro: "Unlimited", olai_team: "Unlimited", olai_enterprise: "Unlimited" } },
  { type: "feature", label: "Card sharing (link, QR, NFC, email, SMS)", values: { free: "Unlimited", solo: "Unlimited", olai_pro: "Unlimited", olai_team: "Unlimited", olai_enterprise: "Unlimited" } },
  { type: "feature", label: "Add to Apple / Google Wallet", values: { free: true, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Pana branding on card", values: { free: "Shown", solo: "Removed", olai_pro: "Removed", olai_team: "Removed", olai_enterprise: "Removed" } },
  { type: "feature", label: "Custom colours, logo & card design", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Branded QR codes", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Admin-controlled card templates", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Bulk card creation for team", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "Email signatures & virtual backgrounds" },
  { type: "feature", label: "Email signature", values: { free: "1 basic (Pana branded)", solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Virtual background for Zoom / Meet / Teams", values: { free: "1 basic (Pana branded)", solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Custom signature & background designs", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Admin-controlled signatures & backgrounds", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Signature sync with Google Workspace / M365", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "Lead capture" },
  { type: "feature", label: "Business card scanner", values: { free: "10 / month", solo: "100 / month", olai_pro: "Unlimited", olai_team: "Unlimited", olai_enterprise: "Unlimited" } },
  { type: "feature", label: "Lead capture form on card", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Event badge scanning", values: { free: "1 scan + enrichment (uses AI credits)", solo: "Uses AI credits", olai_pro: "Uses AI credits", olai_team: "Uses AI credits", olai_enterprise: "Unlimited" } },
  { type: "feature", label: "Notes & tags on contacts", values: { free: true, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "AI credits & enrichment" },
  { type: "feature", label: "AI credits", values: { free: "20 one-time (first month)", solo: "100 / month", olai_pro: "200 / month", olai_team: "250 / month, shared · rolls over", olai_enterprise: "Custom · rolls over" } },
  { type: "feature", label: "AI contact enrichment (company, role, LinkedIn)", values: { free: "Uses credits", solo: "Uses credits", olai_pro: "Uses credits", olai_team: "Uses credits", olai_enterprise: "Uses credits" } },
  { type: "feature", label: "Credit top-ups (buy extra credits)", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "Contacts & data" },
  { type: "feature", label: "Contact import", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Contact export (CSV / Excel)", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Shared team contact directory", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "Integrations" },
  { type: "feature", label: "Google Calendar", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Outlook / Microsoft 365 calendar", values: { free: false, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "CRM sync (HubSpot, Salesforce, Zoho)", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Calendly", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "HubSpot Meetings", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Zapier / webhooks", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "Analytics" },
  { type: "feature", label: "Card views & taps", values: { free: true, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Lead source & event analytics", values: { free: false, solo: false, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Team performance dashboard", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "Team & admin" },
  { type: "feature", label: "Team-level access & roles (admin / manager / member)", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Admin dashboard to manage users & cards", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Centralised billing", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Pooled team AI credits", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "section", label: "Support" },
  { type: "feature", label: "Help centre & email support", values: { free: true, solo: true, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Priority support", values: { free: false, solo: false, olai_pro: true, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Dedicated onboarding", values: { free: false, solo: false, olai_pro: false, olai_team: true, olai_enterprise: true } },
  { type: "feature", label: "Dedicated Customer Success Manager (CSM)", values: { free: false, solo: false, olai_pro: false, olai_team: false, olai_enterprise: true } },
  { type: "feature", label: "Custom reporting", values: { free: false, solo: false, olai_pro: false, olai_team: false, olai_enterprise: true } },
  { type: "section", label: "Commercial" },
  { type: "feature", label: "Minimum users", values: { free: "1", solo: "1", olai_pro: "1", olai_team: "1", olai_enterprise: "3" } },
  { type: "feature", label: "Custom contract terms", values: { free: false, solo: false, olai_pro: false, olai_team: false, olai_enterprise: true } },
  { type: "feature", label: "Volume-based pricing", values: { free: false, solo: false, olai_pro: false, olai_team: false, olai_enterprise: true } },
  { type: "feature", label: "Invoice billing", values: { free: false, solo: false, olai_pro: false, olai_team: false, olai_enterprise: true } },
  { type: "feature", label: "Payment", values: { free: false, solo: "Card / UPI", olai_pro: "Card / UPI", olai_team: "Card / UPI", olai_enterprise: "Card / UPI, invoice / bank transfer" } },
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

/**
 * Olai tiers / lookup keys (olai_pro_usd_monthly …). Checked before the
 * generic matching so "olai_enterprise" never resolves to Team Enterprise and
 * "olai_pro" never resolves to the legacy $19 Pro.
 */
function olaiPlanIdFromKey(s: string): string | null {
  if (s.startsWith("olai_enterprise")) return "olai_enterprise";
  if (s.startsWith("olai_team")) return "olai_team";
  if (s.startsWith("olai_pro")) return "olai_pro";
  return null;
}

/** Map Stripe lookup_key / price id to a UI plan id. */
export function guessPlanIdFromLookupKey(
  key: string | null | undefined,
): string | null {
  const s = (key || "").toLowerCase().trim();
  if (!s) return null;
  const olai = olaiPlanIdFromKey(s);
  if (olai) return olai;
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
  // individual_pro_* — avoid matching "professional"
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
    const olai = olaiPlanIdFromKey(tier);
    if (olai) return olai;
    if (tier.includes("enterprise")) return "enterprise";
    if (tier.includes("growth")) return "growth";
    if (tier.includes("professional")) return "professional";
    if (tier === "team_business" || tier === "business") return "business";
    if (tier.includes("host")) return "host";
    if (tier.includes("elite")) return "elite";
    if (tier.includes("lite")) return "lite";
    if (tier === "free") return "free";
    if (tier.includes("solo") || tier.includes("starter")) {
      return "solo";
    }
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
  if (segment === "team") return "business";
  return "solo";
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
    // Olai Pro / Team: multi-currency Prices like Starter (USD + INR on one Price).
    olai_pro: `olai_pro_usd_${period}`,
    olai_team: `olai_team_usd_${period}`,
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

/**
 * Olai plans shown on the Plans page: Starter, Pro, Team, Enterprise.
 * Starter stays first: the onboarding paywall uses `[0]`.
 */
export function individualCheckoutPlans(): PricingPlan[] {
  const order = ["solo", "olai_pro", "olai_team", "olai_enterprise"];
  return order
    .map((id) => PRICING_PLANS.find((p) => p.id === id))
    .filter((p): p is PricingPlan => Boolean(p));
}

/** Free + the four paid Olai plans, for the comparison table. */
export function olaiComparisonPlans(): PricingPlan[] {
  return (OLAI_PLAN_IDS as readonly string[])
    .map((id) => PRICING_PLANS.find((p) => p.id === id))
    .filter((p): p is PricingPlan => Boolean(p));
}

export const PUBLIC_PRICING_URL = "https://www.pana.space/events/pricing";
