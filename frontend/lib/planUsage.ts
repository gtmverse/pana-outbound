/**
 * Helpers for workspace plan entitlements + usage from billing summary.
 */

export type UsageBucket = {
  used?: number | null;
  limit?: number | null;
  /** Seats only: invitations sent but not yet accepted (not counted in `used`). */
  pending_invites?: number | null;
};

export type BillingUsage = {
  seats?: UsageBucket;
  contacts?: UsageBucket;
  emails_month?: UsageBucket;
  badge_scans?: UsageBucket;
  digital_cards?: UsageBucket;
  ai_credits?: {
    balance?: number | string | null;
    /** Remaining monthly allotment (resets each billing period). */
    plan_balance?: number | string | null;
    /** One-time pack credits (roll over). */
    purchased_balance?: number | string | null;
    monthly_grant?: number | null;
    /** Plan-pool credits actually consumed this period (ledger). */
    plan_spent?: number | string | null;
    lifetime_debited?: number | string | null;
    lifetime_credited?: number | string | null;
  };
  plan_tier?: string;
  segment?: string;
};

export type BillingEntitlements = {
  plan_tier?: string;
  segment?: string;
  label?: string;
  features?: Record<string, unknown>;
  limits?: Record<string, number | null>;
  enforcement_mode?: string;
  override_active?: boolean;
};

export function formatUsagePair(bucket?: UsageBucket | null): string {
  if (!bucket) return "—";
  const used = Number(bucket.used ?? 0);
  if (bucket.limit == null) return `${used} / Unlimited`;
  return `${used} / ${bucket.limit}`;
}

/** Progress 0–100 for a used/limit pair. Unlimited → 0 bar. */
export function usageProgressPercent(bucket?: UsageBucket | null): number | undefined {
  if (!bucket || bucket.limit == null || Number(bucket.limit) <= 0) {
    if (bucket && bucket.limit === 0) return 100;
    return undefined;
  }
  const used = Number(bucket.used ?? 0);
  const limit = Number(bucket.limit);
  return Math.min(100, Math.round((used / limit) * 100));
}

export function hasPlanFeature(
  entitlements: BillingEntitlements | null | undefined,
  feature: string,
): boolean {
  const value = entitlements?.features?.[feature];
  if (value === true) return true;
  if (value === false || value == null || value === "" || value === "none") {
    return false;
  }
  return Boolean(value);
}

export function formatCreditBalance(
  ai?: BillingUsage["ai_credits"] | null,
): string {
  if (!ai) return "—";
  const plan =
    ai.plan_balance == null ? null : Math.round(Number(ai.plan_balance) * 1000) / 1000;
  const purchased =
    ai.purchased_balance == null
      ? null
      : Math.round(Number(ai.purchased_balance) * 1000) / 1000;
  const balance = ai.balance == null ? 0 : Number(ai.balance);
  const grant = ai.monthly_grant;

  if (plan != null || purchased != null) {
    const remaining = plan ?? 0;
    // Prefer ledger spend. Falling back to (cap − remaining) counts a missing
    // grant or a raised cap as if those credits were used.
    const used =
      ai.plan_spent != null
        ? Math.max(0, Math.round(Number(ai.plan_spent) * 1000) / 1000)
        : grant == null
          ? remaining
          : Math.max(0, Math.round((Number(grant) - remaining) * 1000) / 1000);
    const planPart = grant == null ? `${remaining}` : `${used} / ${grant}`;
    const packPart =
      purchased != null && purchased > 0 ? ` + ${purchased}` : "";
    return `${planPart}${packPart}`;
  }

  if (grant == null) return `${balance} available`;
  return `${balance} / ${grant} mo`;
}

/** Remaining units before hitting the limit. null = unlimited / unknown. */
export function usageRemaining(bucket?: UsageBucket | null): number | null {
  if (!bucket || bucket.limit == null) return null;
  return Math.max(0, Number(bucket.limit) - Number(bucket.used ?? 0));
}

/** Quota banners only when the API is actually enforcing plans. */
export function quotaEnforced(
  entitlements?: { enforcement_mode?: string | null } | null,
): boolean {
  const mode = (entitlements?.enforcement_mode || "off").toLowerCase();
  return mode === "soft" || mode === "hard";
}

/** True when used >= limit (finite limits only). */
export function isUsageAtLimit(bucket?: UsageBucket | null): boolean {
  if (!bucket || bucket.limit == null) return false;
  return Number(bucket.used ?? 0) >= Number(bucket.limit);
}

/** Keys whose usage is a used/limit bucket (not ai_credits). */
export type CountedUsageKey =
  | "seats"
  | "contacts"
  | "emails_month"
  | "badge_scans"
  | "digital_cards";

/**
 * Optimistic used-count patch for a billing usage snapshot.
 * Does not go below 0. Leaves other buckets unchanged.
 */
export function adjustUsageBucket<T extends { usage?: BillingUsage }>(
  snapshot: T | undefined,
  key: CountedUsageKey,
  delta: number,
): T | undefined {
  if (!snapshot?.usage) return snapshot;
  const bucket = snapshot.usage[key];
  if (!bucket) return snapshot;
  const used = Math.max(0, Number(bucket.used ?? 0) + delta);
  return {
    ...snapshot,
    usage: {
      ...snapshot.usage,
      [key]: { ...bucket, used },
    },
  };
}

export function contactsLimitReachedMessage(bucket?: UsageBucket | null): string {
  const limit = bucket?.limit;
  const pair = formatUsagePair(bucket);
  const limitLabel =
    limit == null ? "contacts" : `${limit} contact${Number(limit) === 1 ? "" : "s"}`;
  return `Your plan includes ${limitLabel} and you've reached the limit (${pair}). Upgrade to add more.`;
}

/** Email campaigns feature (matches backend billing_gate). */
export function hasEmailCampaignsEntitlement(
  entitlements: BillingEntitlements | null | undefined,
): boolean {
  return (
    hasPlanFeature(entitlements, "email_campaigns") ||
    hasPlanFeature(entitlements, "campaign_hub")
  );
}

/** Email templates: false on Free, "basic" on Lite, "advanced" on Pro+. */
export function hasEmailTemplatesEntitlement(
  entitlements: BillingEntitlements | null | undefined,
): boolean {
  return hasPlanFeature(entitlements, "email_templates");
}
