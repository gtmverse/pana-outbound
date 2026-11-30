import useSWR from "swr";
import { useCallback } from "react";
import apiClient from "@/lib/apiClient";
import type {
  BillingEntitlements,
  BillingUsage,
  CountedUsageKey,
} from "@/lib/planUsage";
import {
  adjustUsageBucket,
  hasEmailCampaignsEntitlement,
  hasEmailTemplatesEntitlement,
  hasPlanFeature,
  isUsageAtLimit,
  usageRemaining,
} from "@/lib/planUsage";

export type WorkspaceBillingSummary = {
  stripe_configured: boolean;
  plans: Array<{
    lookup_key: string;
    price_id?: string;
    label: string;
    trial_days: number;
  }>;
  default_lookup_key: string;
  default_price_id?: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  billing_price_id: string;
  billing_currency?: string;
  plan_tier?: string;
  plan_segment?: string;
  subscription_status: string;
  subscription_trial_end: string | null;
  subscription_current_period_end: string | null;
  has_active_subscription: boolean;
  can_manage_billing: boolean;
  entitlements?: BillingEntitlements;
  usage?: BillingUsage;
  credits?: Record<string, unknown>;
};

/**
 * Shared SWR loader for GET /v1/workspaces/{id}/billing/ (entitlements + usage).
 */
export function useWorkspaceBilling(workspaceId?: string | null) {
  const key = workspaceId ? (["workspace-billing", workspaceId] as const) : null;
  const swr = useSWR<WorkspaceBillingSummary>(key, () =>
    apiClient.getWorkspaceBilling(workspaceId as string),
  );

  const entitlements = swr.data?.entitlements;
  const usage = swr.data?.usage;
  const billingLoaded = Boolean(swr.data) && !swr.isLoading;

  const shiftUsage = useCallback(
    (key: CountedUsageKey, delta: number) =>
      swr.mutate(
        (current) => adjustUsageBucket(current, key, delta),
        { revalidate: true },
      ),
    [swr.mutate],
  );

  return {
    ...swr,
    billing: swr.data,
    entitlements,
    usage,
    billingLoaded,
    shiftUsage,
    hasFeature: (feature: string) => hasPlanFeature(entitlements, feature),
    hasEmailCampaigns: () => hasEmailCampaignsEntitlement(entitlements),
    hasEmailTemplates: () => hasEmailTemplatesEntitlement(entitlements),
    isQuotaAtLimit: (key: keyof BillingUsage) => {
      const bucket = usage?.[key];
      if (!bucket || typeof bucket !== "object" || !("used" in bucket)) {
        return false;
      }
      return isUsageAtLimit(bucket as { used?: number | null; limit?: number | null });
    },
    quotaRemaining: (key: keyof BillingUsage) => {
      const bucket = usage?.[key];
      if (!bucket || typeof bucket !== "object" || !("used" in bucket)) {
        return null;
      }
      return usageRemaining(bucket as { used?: number | null; limit?: number | null });
    },
    planTier: swr.data?.plan_tier || entitlements?.plan_tier || "free",
  };
}
