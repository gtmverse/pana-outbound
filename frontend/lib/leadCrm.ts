/** CRM push/sync helpers for leads list UI. */

export const CRM_PROVIDER_LABELS: Record<string, string> = {
  hubspot: "HubSpot",
  attio: "Attio",
  pipedrive: "Pipedrive",
  salesforce: "Salesforce",
  "zoho-crm": "Zoho CRM",
  "microsoft-dynamics-365": "Microsoft Dynamics 365",
};

type LeadCrmFields = {
  source?: string | null;
  matched_crm_provider?: string | null;
  matched_crm_id?: string | null;
  raw_payload?: Record<string, unknown> | null;
};

export function getLeadCrmLinks(
  lead: LeadCrmFields | null | undefined,
): Record<string, { id?: string; pushed_at?: string }> {
  const raw = lead?.raw_payload;
  if (!raw || typeof raw !== "object") return {};
  const links = raw.crm_links;
  if (!links || typeof links !== "object") return {};
  return links as Record<string, { id?: string; pushed_at?: string }>;
}

/**
 * Providers this lead was explicitly pushed to (via crm_links).
 * Does not infer from matched_crm_provider alone — that can be set by auto-sync on create
 * and must not rewrite Manual Entry / QR / etc. as "pushed to CRM" on hover.
 */
export function getLeadCrmDestinations(lead: LeadCrmFields | null | undefined): string[] {
  if (!lead) return [];
  const providers = new Set<string>();
  for (const [provider, meta] of Object.entries(getLeadCrmLinks(lead))) {
    if (meta?.id) providers.add(provider);
  }
  return Array.from(providers).sort((a, b) =>
    (CRM_PROVIDER_LABELS[a] || a).localeCompare(CRM_PROVIDER_LABELS[b] || b),
  );
}

export function leadCrmDestinationLabels(lead: LeadCrmFields | null | undefined): string[] {
  return getLeadCrmDestinations(lead).map(
    (p) => CRM_PROVIDER_LABELS[p] || p.replace(/_/g, " "),
  );
}

export function leadCrmPushTooltip(lead: LeadCrmFields | null | undefined): string | null {
  const labels = leadCrmDestinationLabels(lead);
  if (!labels.length) return null;
  return `Pushed to: ${labels.join(", ")}`;
}

/** Resolve inbound CRM sync source to a specific provider label when possible. */
export function resolveCrmSyncProvider(
  lead: LeadCrmFields | null | undefined,
): string | null {
  if (!lead) return null;
  if (lead.source === "hubspot") return "hubspot";
  if (lead.source === "attio") return "attio";
  if (lead.source === "pipedrive") return "pipedrive";
  if (lead.source === "salesforce") return "salesforce";
  if (lead.source === "zoho-crm") return "zoho-crm";
  if (lead.source === "microsoft-dynamics-365") return "microsoft-dynamics-365";
  if (lead.source !== "crm") return null;
  const channel = (lead.matched_crm_provider || "").trim().toLowerCase();
  if (channel && CRM_PROVIDER_LABELS[channel]) return channel;
  const raw = lead.raw_payload;
  if (raw && typeof raw === "object") {
    if (raw.hubspot_sync) return "hubspot";
    if (raw.attio_sync) return "attio";
    if (raw.zoho_sync) return "zoho-crm";
    if (raw.dynamics_sync) return "microsoft-dynamics-365";
  }
  return null;
}

export function hasLeadCrmPush(lead: LeadCrmFields | null | undefined): boolean {
  return getLeadCrmDestinations(lead).length > 0;
}

export type CrmPushProvider = "hubspot" | "pipedrive" | "salesforce";

type LeadPushFields = LeadCrmFields & {
  email?: string | null;
};

/** Whether a lead can be pushed to a CRM (email required unless already linked). */
export function canPushLeadToCrm(
  lead: LeadPushFields | null | undefined,
  provider: CrmPushProvider,
): boolean {
  if (!lead) return false;
  if ((lead.email || "").trim()) return true;
  return Boolean(getLeadCrmLinks(lead)[provider]?.id);
}

export function crmPushBlockedReason(
  lead: LeadPushFields | null | undefined,
  provider: CrmPushProvider,
): string | null {
  if (canPushLeadToCrm(lead, provider)) return null;
  const label = CRM_PROVIDER_LABELS[provider] || provider;
  return `Add an email to push to ${label}.`;
}

export function countLeadsMissingEmailForCrmPush(
  leads: LeadPushFields[],
  provider: CrmPushProvider,
): number {
  return leads.filter((lead) => !canPushLeadToCrm(lead, provider)).length;
}
