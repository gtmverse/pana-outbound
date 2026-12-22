/**
 * Pana Outbound pricing: pay as you go.
 *
 * Every workspace gets every feature. The agents spend credits for what they
 * do, and credits are bought in one-time packs that never expire. There are
 * no subscription tiers; Enterprise is a custom deal.
 *
 * Mirrors backend/apps/billing/data/stripe-product-catalog.csv (packs) and
 * CREDIT_RATES in backend/project/settings/base.py (costs).
 */

export type CreditPack = {
  credits: number;
  priceUsd: number;
  /** Stripe price lookup_key for the one-time purchase. */
  lookupKey: string;
  popular?: boolean;
};

/** Credits one prospect costs end to end: unlock (2) + personalised opener (1). */
export const CREDITS_PER_PROSPECT = 3;

/** Credits every new workspace starts with (backend WELCOME_CREDITS). */
export const WELCOME_CREDITS = 150;

export const CREDIT_PACKS: CreditPack[] = [
  { credits: 1000, priceUsd: 29, lookupKey: "addon_credits_1000_usd" },
  { credits: 5000, priceUsd: 129, lookupKey: "addon_credits_5000_usd", popular: true },
  { credits: 10000, priceUsd: 229, lookupKey: "addon_credits_10000_usd" },
  { credits: 25000, priceUsd: 499, lookupKey: "addon_credits_25000_usd" },
];

/** What the agents spend credits on. */
export const CREDIT_COSTS: { action: string; detail: string; credits: number }[] = [
  { action: "Find and unlock a prospect", detail: "Scout finds a verified buyer and their email", credits: 2 },
  { action: "Write their first email", detail: "Quill personalises the opener for that person", credits: 1 },
  { action: "Draft a reply", detail: "Echo reads an inbound reply and drafts the answer", credits: 1 },
  { action: "Plan a segment's sequence", detail: "Once per segment", credits: 2 },
  { action: "Learn your company", detail: "Once, when Atlas reads your website", credits: 5 },
  { action: "Ask the team", detail: "Each instruction you type to the agents", credits: 1 },
];

/** Included for every workspace, whatever it spends. */
export const INCLUDED = [
  "Every agent: Atlas, Scout, Quill, Relay and Echo",
  "Unlimited users, mailboxes and segments",
  "Sending, follow-ups and reply tracking",
  "CRM sync, calendar and meeting booking",
  "API access and webhooks",
];

export const SALES_EMAIL = "support@pana.space";

/** Ledger `source` → what a person reads in the activity list. */
export const LEDGER_LABELS: Record<string, string> = {
  outbound_prospect_unlock: "Unlocked a prospect",
  outbound_ai_personalize: "Wrote a first email",
  outbound_reply_ai: "Drafted a reply",
  outbound_sequence_write: "Planned a sequence",
  outbound_company_analyze: "Learned your company",
  outbound_agent_command: "Instruction to the team",
  lead_enrich: "Enriched a lead",
  lead_enrich_phone: "Revealed a phone number",
  stripe_credit_pack: "Bought credits",
  welcome_grant: "Welcome credits",
  manual_grant: "Credits added by thalir",
  plan_grant: "Monthly credits",
  plan_expire: "Monthly credits expired",
};

export function ledgerLabel(source: string | null | undefined): string {
  const key = (source || "").trim();
  if (LEDGER_LABELS[key]) return LEDGER_LABELS[key];
  return key ? key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Credits";
}

export function prospectsFor(credits: number): number {
  return Math.max(0, Math.floor(credits / CREDITS_PER_PROSPECT));
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString("en-US", { maximumFractionDigits: amount % 1 ? 2 : 0 })}`;
}

export function pricePerProspect(pack: CreditPack): string {
  const cents = (pack.priceUsd / prospectsFor(pack.credits)) * 100;
  return `${cents < 10 ? cents.toFixed(1) : Math.round(cents)}¢ a prospect`;
}

/** True when the workspace is on a custom Enterprise deal. */
export function isEnterprise(billing: any): boolean {
  const tier = (billing?.entitlements?.plan_tier || billing?.plan_tier || "").toLowerCase();
  return tier.includes("enterprise");
}
