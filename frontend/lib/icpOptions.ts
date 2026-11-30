import useSWR, { useSWRConfig } from "swr";
import apiClient from "@/lib/apiClient";
import type { IcpProfileDraft, IcpRangeBand } from "@/lib/icpProfiles";

/** Which ICP dropdown a value belongs to (`type` on the backend's single options table). */
export type IcpOptionType =
  | "industry"
  | "company_type"
  | "location"
  | "technology"
  | "keyword"
  | "named_account"
  | "function"
  | "job_title"
  | "seniority"
  | "gender"
  | "signal"
  | "domain"
  | "company_size"
  | "revenue_band";

export type IcpOption = {
  id: string;
  type: IcpOptionType;
  value: string;
  metadata: { min?: number | null; max?: number | null } & Record<string, unknown>;
  sort_order: number;
  /** System defaults are shared by every workspace and can't be deleted. */
  is_system: boolean;
  created_at: string;
  /** Present on create: false when an existing value was reused. */
  created?: boolean;
};

type ListKey = {
  [K in keyof IcpProfileDraft]-?: IcpProfileDraft[K] extends string[] ? K : never;
}[keyof IcpProfileDraft];

/** The dropdown each ICP profile list field draws from. Include and exclude lists share one. */
export const ICP_FIELD_OPTION_TYPES: Record<ListKey, IcpOptionType> = {
  industries: "industry",
  excluded_industries: "industry",
  company_types: "company_type",
  excluded_company_types: "company_type",
  headquarters: "location",
  operating_markets: "location",
  technologies: "technology",
  keywords: "keyword",
  named_accounts: "named_account",
  functions: "function",
  job_titles: "job_title",
  seniority: "seniority",
  genders: "gender",
  preferred_signals: "signal",
  excluded_domains: "domain",
};

const base = (workspaceId: string) => `/v1/workspaces/${workspaceId}/icp-options/`;

export function listIcpOptions(
  workspaceId: string,
  type: IcpOptionType,
  opts: { q?: string; limit?: number } = {},
): Promise<IcpOption[]> {
  const params: Record<string, string> = { type };
  if (opts.q) params.q = opts.q;
  if (opts.limit) params.limit = String(opts.limit);
  return apiClient.fetch(base(workspaceId), { params });
}

/** Get-or-create: returns the existing option (any letter case) or the newly stored one. */
export function createIcpOption(
  workspaceId: string,
  type: IcpOptionType,
  value: string,
): Promise<IcpOption> {
  return apiClient.fetch(base(workspaceId), {
    method: "POST",
    body: JSON.stringify({ type, value }),
  });
}

export function deleteIcpOption(workspaceId: string, id: string) {
  return apiClient.fetch(`${base(workspaceId)}${id}/`, { method: "DELETE" });
}

const KEY = "icp-options";

export function icpOptionsKey(
  workspaceId: string | undefined,
  type: IcpOptionType,
  q = "",
  limit?: number,
) {
  return workspaceId ? [KEY, workspaceId, type, q.trim().toLowerCase(), limit ?? null] : null;
}

/** Options for one dropdown, optionally filtered server-side by a search query. */
export function useIcpOptions(
  workspaceId: string | undefined,
  type: IcpOptionType,
  query = "",
  limit?: number,
) {
  return useSWR<IcpOption[]>(
    icpOptionsKey(workspaceId, type, query, limit),
    () => listIcpOptions(workspaceId!, type, { q: query.trim(), limit }),
    { keepPreviousData: true, revalidateOnFocus: false, dedupingInterval: 30_000 },
  );
}

/**
 * Returns a function that refreshes every cached search of one dropdown, or of all the
 * workspace's dropdowns when no type is given (saving a profile can register values).
 */
export function useRefreshIcpOptions() {
  const { mutate } = useSWRConfig();
  // Passing only the filter revalidates matching keys without clearing their data.
  return (workspaceId: string, type?: IcpOptionType) =>
    mutate(
      (key) =>
        Array.isArray(key) &&
        key[0] === KEY &&
        key[1] === workspaceId &&
        (!type || key[2] === type),
    );
}

/** Range presets (company size / revenue) from the backend, or the fallback while loading. */
export function useIcpRangeBands(
  workspaceId: string | undefined,
  type: "company_size" | "revenue_band",
  fallback: IcpRangeBand[],
): IcpRangeBand[] {
  const { data } = useIcpOptions(workspaceId, type, "", 100);
  if (!data?.length) return fallback;
  return data.map((o) => ({
    label: o.value,
    min: o.metadata?.min ?? null,
    max: o.metadata?.max ?? null,
  }));
}

/** Plain values for a simple select / datalist. */
export function useIcpOptionValues(
  workspaceId: string | undefined,
  type: IcpOptionType,
  limit = 200,
): string[] {
  const { data } = useIcpOptions(workspaceId, type, "", limit);
  return (data ?? []).map((o) => o.value);
}
