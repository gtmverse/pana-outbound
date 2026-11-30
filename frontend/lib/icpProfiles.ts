import apiClient from "@/lib/apiClient";

export type IcpProfile = {
  id: string;
  is_default: boolean;
  name: string;
  description: string;
  industries: string[];
  company_types: string[];
  employees_min: number | null;
  employees_max: number | null;
  revenue_min_musd: string | number | null;
  revenue_max_musd: string | number | null;
  headquarters: string[];
  operating_markets: string[];
  technologies: string[];
  keywords: string[];
  named_accounts: string[];
  functions: string[];
  job_titles: string[];
  seniority: string[];
  age_min: number | null;
  age_max: number | null;
  genders: string[];
  include_unknown_demographics: boolean;
  priority_notes: string;
  preferred_signals: string[];
  excluded_industries: string[];
  excluded_company_types: string[];
  excluded_domains: string[];
  exclude_customers: boolean;
  exclude_competitors: boolean;
  created_at?: string;
  updated_at?: string | null;
};

export type IcpProfileDraft = Omit<IcpProfile, "id" | "is_default"> & {
  id?: string;
  is_default?: boolean;
};

export type CompanyProfile = {
  name: string;
  legal_name: string;
  website: string;
  linkedin_url: string;
  industry: string;
  employee_count: string;
  hq_country: string;
  hq_city: string;
  description: string;
  products: string;
  value_proposition: string;
};

export type Competitor = {
  id: string;
  name: string;
  domain: string;
  additional_domains: string[];
};

export type IcpRangeBand = { label: string; min: number | null; max: number | null };

/**
 * Range presets used until the backend's ICP options load (types `company_size` and
 * `revenue_band`). Every other ICP dropdown is served by the options API; see
 * `@/lib/icpOptions`.
 */
export const ICP_RANGE_PRESETS = {
  companySizes: [
    { label: "1–10", min: 1, max: 10 },
    { label: "11–50", min: 11, max: 50 },
    { label: "51–200", min: 51, max: 200 },
    { label: "201–500", min: 201, max: 500 },
    { label: "501–1,000", min: 501, max: 1000 },
    { label: "1,001–5,000", min: 1001, max: 5000 },
    { label: "5,001+", min: 5001, max: null },
  ] as IcpRangeBand[],
  /** Annual revenue in USD millions. */
  revenueBands: [
    { label: "Under $1M", min: null, max: 1 },
    { label: "$1M–$10M", min: 1, max: 10 },
    { label: "$10M–$50M", min: 10, max: 50 },
    { label: "$50M–$100M", min: 50, max: 100 },
    { label: "$100M–$500M", min: 100, max: 500 },
    { label: "$500M+", min: 500, max: null },
  ] as IcpRangeBand[],
};

export function emptyIcpProfile(): IcpProfileDraft {
  return {
    name: "",
    description: "",
    industries: [],
    company_types: [],
    employees_min: null,
    employees_max: null,
    revenue_min_musd: null,
    revenue_max_musd: null,
    headquarters: [],
    operating_markets: [],
    technologies: [],
    keywords: [],
    named_accounts: [],
    functions: [],
    job_titles: [],
    seniority: [],
    age_min: null,
    age_max: null,
    genders: [],
    include_unknown_demographics: true,
    priority_notes: "",
    preferred_signals: [],
    excluded_industries: [],
    excluded_company_types: [],
    excluded_domains: [],
    exclude_customers: true,
    exclude_competitors: true,
    updated_at: null,
  };
}

const READ_ONLY_KEYS = ["id", "is_default", "created_at", "updated_at"] as const;

export function icpProfilePayload(draft: IcpProfileDraft) {
  const payload: Record<string, unknown> = { ...draft };
  for (const key of READ_ONLY_KEYS) delete payload[key];
  return payload;
}

function present(v: unknown) {
  return v !== null && v !== undefined && v !== "";
}

/** Returns a user-facing error, or "" when the draft can be saved. */
export function validateIcpProfile(p: IcpProfileDraft): string {
  if (!p.name.trim()) return "Add an ICP name.";
  const ranges: [keyof IcpProfileDraft, keyof IcpProfileDraft, string][] = [
    ["employees_min", "employees_max", "Employee range"],
    ["revenue_min_musd", "revenue_max_musd", "Revenue range"],
    ["age_min", "age_max", "Age range"],
  ];
  for (const [a, b, label] of ranges) {
    if (present(p[a]) && present(p[b]) && Number(p[a]) > Number(p[b]))
      return `${label} minimum must be lower than maximum.`;
  }
  for (const key of ["age_min", "age_max"] as const) {
    const v = p[key];
    if (present(v) && (!Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > 120))
      return "Age must be a whole number between 0 and 120.";
  }
  return "";
}

/** Where the ICP's companies are: target locations, else headquarters. */
export function icpLocations(p: Pick<IcpProfile, "operating_markets" | "headquarters">) {
  const list = p.operating_markets?.length ? p.operating_markets : p.headquarters || [];
  return list.join(", ");
}

export function icpSizeLabel(p: Pick<IcpProfile, "employees_min" | "employees_max">) {
  const { employees_min: min, employees_max: max } = p;
  if (min == null && max == null) return "Any size";
  if (max == null) return `${min}+ employees`;
  if (min == null) return `Up to ${max} employees`;
  return `${min}–${max} employees`;
}

/** Normalize a website or domain to a bare hostname; "" when invalid. */
export function domainOf(value: string): string {
  try {
    const raw = /^[a-z]+:\/\//i.test(value) ? value : `https://${value}`;
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
    return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)
      ? host
      : "";
  } catch {
    return "";
  }
}

const ws = (workspaceId: string) => `/v1/workspaces/${workspaceId}`;

export function listIcpProfiles(workspaceId: string): Promise<IcpProfile[]> {
  return apiClient.fetch(`${ws(workspaceId)}/icp-profiles/`);
}

export function createIcpProfile(workspaceId: string, draft: IcpProfileDraft) {
  return apiClient.fetch(`${ws(workspaceId)}/icp-profiles/`, {
    method: "POST",
    body: JSON.stringify(icpProfilePayload(draft)),
  });
}

export function updateIcpProfile(workspaceId: string, id: string, draft: IcpProfileDraft) {
  return apiClient.fetch(`${ws(workspaceId)}/icp-profiles/${id}/`, {
    method: "PATCH",
    body: JSON.stringify(icpProfilePayload(draft)),
  });
}

export function deleteIcpProfile(workspaceId: string, id: string) {
  return apiClient.fetch(`${ws(workspaceId)}/icp-profiles/${id}/`, {
    method: "DELETE",
  });
}

export function setDefaultIcpProfile(workspaceId: string, id: string) {
  return apiClient.fetch(`${ws(workspaceId)}/icp-profiles/${id}/set-default/`, {
    method: "POST",
  });
}

export function getCompanyProfile(workspaceId: string): Promise<CompanyProfile> {
  return apiClient.fetch(`${ws(workspaceId)}/company-profile/`);
}

export function saveCompanyProfile(workspaceId: string, payload: Partial<CompanyProfile>) {
  return apiClient.fetch(`${ws(workspaceId)}/company-profile/`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listCompetitors(workspaceId: string): Promise<Competitor[]> {
  return apiClient.fetch(`${ws(workspaceId)}/competitors/`);
}

export function createCompetitor(workspaceId: string, payload: Omit<Competitor, "id">) {
  return apiClient.fetch(`${ws(workspaceId)}/competitors/`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCompetitor(
  workspaceId: string,
  id: string,
  payload: Omit<Competitor, "id">,
) {
  return apiClient.fetch(`${ws(workspaceId)}/competitors/${id}/`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteCompetitor(workspaceId: string, id: string) {
  return apiClient.fetch(`${ws(workspaceId)}/competitors/${id}/`, {
    method: "DELETE",
  });
}
