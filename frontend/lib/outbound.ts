/**
 * Client for the AI outbound API (`/api/v1/<workspace_id>/outbound/…`).
 * Company profile → ICPs → autopilot campaigns → campaign leads, plus accounts.
 */
import apiClient from "@/lib/apiClient";

export type CompanyProfileStatus = "empty" | "analyzing" | "ready" | "failed";

export type CompanyProfile = {
  website_url: string;
  company_name: string;
  summary: string;
  offering: string;
  value_props: string[];
  proof_points: string[];
  target_customers: string[];
  competitors: string[];
  tone: string;
  status: CompanyProfileStatus;
  error?: string | null;
  analyzed_at?: string | null;
};

export type IcpFilters = {
  person_titles: string[];
  person_seniorities: string[];
  person_locations: string[];
  /** Apollo employee ranges, e.g. "51,200". */
  organization_num_employees_ranges: string[];
  organization_locations: string[];
  q_organization_keyword_tags: string[];
  organization_industries: string[];
  technologies: string[];
};

export type IcpPersona = { pains: string[]; angle: string };
export type IcpExclusions = { domains: string[]; company_names: string[] };

export type IcpDraft = {
  name: string;
  description: string;
  filters: IcpFilters;
  persona: IcpPersona;
  exclusions: IcpExclusions;
};

export type Icp = IcpDraft & {
  id: string;
  source: "website_ai" | "user";
  estimated_total: number | null;
  is_exhausted: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type IcpPreview = {
  total: number;
  sample: {
    first_name: string;
    last_name: string;
    title: string;
    company: string;
    location: string;
  }[];
};

export type CampaignStatus = "draft" | "active" | "paused" | "completed" | "stopped";
export type CampaignMode = "review_first" | "autopilot";

export type CampaignBudget = {
  max_total_credits: number | null;
  max_daily_credits: number | null;
  max_leads_per_day: number | null;
  end_date: string | null;
};

export type CampaignStats = {
  sourced: number;
  enriched: number;
  enrolled: number;
  sent: number;
  replied: number;
  positive: number;
  meetings: number;
  credits_spent: number | string;
};

export type Campaign = {
  id: string;
  name: string;
  icp: string;
  icp_name: string;
  status: CampaignStatus;
  pause_reason?: string | null;
  mode: CampaignMode;
  mailbox_ids: string[];
  email_sequence: string | null;
  budget: CampaignBudget;
  stats: CampaignStats;
  review_batch_size?: number;
  review_approved?: boolean;
  created_at: string;
  updated_at: string;
};

export type CampaignEstimate = {
  cost_per_lead: number | string;
  credits_available: number | string;
  estimated_leads: number;
  daily_capacity: number;
};

export type CampaignLeadStage =
  | "sourced"
  | "enriched"
  | "verified"
  | "drafted"
  | "enrolled"
  | "replied"
  | "bounced"
  | "finished"
  | "skipped"
  | "failed";

export type CampaignLead = {
  id: string;
  lead_id: string | null;
  name: string;
  title: string;
  company: string;
  email: string;
  stage: CampaignLeadStage;
  personalization?: { opener?: string } | null;
  credits_spent: number | string;
  updated_at: string;
  error?: string | null;
};

export type Account = {
  id: string;
  name: string;
  domain: string;
  industry: string;
  employee_count: number | null;
  city: string;
  country: string;
  linkedin_url: string;
  website_url: string;
  contacts_count: number;
  created_at: string;
};

export type Paginated<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export type Mailbox = {
  id: string;
  email_address: string;
  display_name?: string;
  provider: string;
  status: string;
  is_default?: boolean;
};

export const EMPTY_FILTERS: IcpFilters = {
  person_titles: [],
  person_seniorities: [],
  person_locations: [],
  organization_num_employees_ranges: [],
  organization_locations: [],
  q_organization_keyword_tags: [],
  organization_industries: [],
  technologies: [],
};

export const EMPTY_ICP_DRAFT: IcpDraft = {
  name: "",
  description: "",
  filters: EMPTY_FILTERS,
  persona: { pains: [], angle: "" },
  exclusions: { domains: [], company_names: [] },
};

export const EMPTY_BUDGET: CampaignBudget = {
  max_total_credits: null,
  max_daily_credits: null,
  max_leads_per_day: null,
  end_date: null,
};

const base = (workspaceId: string) => `/v1/${workspaceId}/outbound`;

/** Lists come back paginated or as a bare array depending on the endpoint. */
export function listResults<T>(data: Paginated<T> | T[] | null | undefined): T[] {
  if (!data) return [];
  return Array.isArray(data) ? data : data.results ?? [];
}

/** Normalises an ICP from the API so every filter array exists. */
export function normalizeIcpDraft<T extends Partial<IcpDraft>>(icp: T): T & IcpDraft {
  return {
    ...icp,
    name: icp.name ?? "",
    description: icp.description ?? "",
    filters: { ...EMPTY_FILTERS, ...(icp.filters ?? {}) },
    persona: { pains: [], angle: "", ...(icp.persona ?? {}) },
    exclusions: { domains: [], company_names: [], ...(icp.exclusions ?? {}) },
  } as T & IcpDraft;
}

export const outbound = {
  getCompanyProfile: (ws: string): Promise<CompanyProfile> =>
    apiClient.get(`${base(ws)}/company-profile/`),
  saveCompanyProfile: (ws: string, data: Partial<CompanyProfile>): Promise<CompanyProfile> =>
    apiClient.put(`${base(ws)}/company-profile/`, data),
  analyzeWebsite: (ws: string, website_url: string): Promise<{ status: CompanyProfileStatus }> =>
    apiClient.post(`${base(ws)}/company-profile/analyze/`, { website_url }),

  listIcps: (ws: string): Promise<Paginated<Icp> | Icp[]> => apiClient.get(`${base(ws)}/icps/`),
  getIcp: (ws: string, id: string): Promise<Icp> => apiClient.get(`${base(ws)}/icps/${id}/`),
  createIcp: (ws: string, data: Partial<IcpDraft> & { source?: Icp["source"] }): Promise<Icp> =>
    apiClient.post(`${base(ws)}/icps/`, data),
  updateIcp: (ws: string, id: string, data: Partial<Icp>): Promise<Icp> =>
    apiClient.patch(`${base(ws)}/icps/${id}/`, data),
  deleteIcp: (ws: string, id: string) => apiClient.delete(`${base(ws)}/icps/${id}/`),
  icpFromText: (ws: string, text: string): Promise<IcpDraft> =>
    apiClient.post(`${base(ws)}/icps/from-text/`, { text }),
  previewIcp: (ws: string, id: string): Promise<IcpPreview> =>
    apiClient.post(`${base(ws)}/icps/${id}/preview/`, {}),

  listCampaigns: (ws: string): Promise<Paginated<Campaign> | Campaign[]> =>
    apiClient.get(`${base(ws)}/campaigns/`),
  getCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/`),
  updateCampaign: (ws: string, id: string, data: Partial<Campaign>): Promise<Campaign> =>
    apiClient.patch(`${base(ws)}/campaigns/${id}/`, data),
  deleteCampaign: (ws: string, id: string) => apiClient.delete(`${base(ws)}/campaigns/${id}/`),
  autoCreateCampaign: (
    ws: string,
    data: {
      icp_id: string;
      mailbox_ids: string[];
      mode: CampaignMode;
      budget: CampaignBudget;
      name?: string;
    },
  ): Promise<Campaign> => apiClient.post(`${base(ws)}/campaigns/auto-create/`, data),
  launchCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/launch/`, {}),
  pauseCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/pause/`, {}),
  resumeCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/resume/`, {}),
  /** Review-first: approve the drafted batch, enroll it and switch to autopilot. */
  approveCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/approve/`, {}),
  getCampaignEstimate: (ws: string, id: string): Promise<CampaignEstimate> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/estimate/`),
  listCampaignLeads: (
    ws: string,
    id: string,
    params: { stage?: string; page?: number },
  ): Promise<Paginated<CampaignLead>> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/leads/`, {
      params: Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== "all"),
      ),
    }),

  listAccounts: (
    ws: string,
    params: { search?: string; page?: number },
  ): Promise<Paginated<Account>> =>
    apiClient.get(`${base(ws)}/accounts/`, {
      params: Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== ""),
      ),
    }),
  getAccount: (ws: string, id: string): Promise<Account> =>
    apiClient.get(`${base(ws)}/accounts/${id}/`),

  listMailboxes: async (ws: string): Promise<Mailbox[]> => {
    const data = await apiClient.getMailboxConnections(ws);
    return listResults<Mailbox>(data);
  },
};

export function formatCredits(raw: number | string | null | undefined): string {
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? ""));
  if (!Number.isFinite(n)) return "0";
  return (Math.round(n * 10) / 10).toLocaleString();
}

export function errorMessage(err: unknown, fallback: string): string {
  const e = err as { message?: string } | null;
  return (e && typeof e.message === "string" && e.message) || fallback;
}

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "Draft",
  active: "Running",
  paused: "Paused",
  completed: "Completed",
  stopped: "Stopped",
};

export const STAGE_LABEL: Record<CampaignLeadStage, string> = {
  sourced: "Sourced",
  enriched: "Enriched",
  verified: "Verified",
  drafted: "Drafted",
  enrolled: "Enrolled",
  replied: "Replied",
  bounced: "Bounced",
  finished: "Finished",
  skipped: "Skipped",
  failed: "Failed",
};

export const SENIORITY_OPTIONS = [
  "owner",
  "founder",
  "c_suite",
  "partner",
  "vp",
  "head",
  "director",
  "manager",
  "senior",
  "entry",
];

export const EMPLOYEE_RANGE_OPTIONS = [
  { value: "1,10", label: "1–10" },
  { value: "11,50", label: "11–50" },
  { value: "51,200", label: "51–200" },
  { value: "201,500", label: "201–500" },
  { value: "501,1000", label: "501–1,000" },
  { value: "1001,5000", label: "1,001–5,000" },
  { value: "5001,10000", label: "5,001–10,000" },
  { value: "10001,1000000", label: "10,001+" },
];
