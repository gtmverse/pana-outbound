import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import {
  buildLeadStatusMap,
  leadStatusesList,
  type LeadStatusRecord,
} from "@/lib/lead-statuses";

export function useLeadStatuses(
  workspaceId: string | null | undefined,
  options?: { includeInactive?: boolean; enabled?: boolean },
) {
  const enabled = options?.enabled !== false;
  const query = options?.includeInactive ? "?include_inactive=1" : "";
  const url =
    workspaceId && enabled
      ? `/v1/${workspaceId}/lead-statuses/${query || ""}`
      : null;

  const { data, error, isLoading, mutate } = useSWR(
    url,
    (u) => apiClient.fetch(u, { silent403: true }),
    {
      shouldRetryOnError: false,
      revalidateOnFocus: false,
      errorRetryCount: 0,
    },
  );

  const statuses = leadStatusesList(data);
  const statusMap = buildLeadStatusMap(statuses);
  const defaultStatus =
    statuses.find((s) => s.is_default && s.is_active) ??
    statuses.find((s) => s.is_active) ??
    null;

  return {
    statuses: statuses.filter((s) => s.is_active),
    allStatuses: statuses,
    statusMap,
    defaultSlug: defaultStatus?.slug ?? "new",
    isLoading,
    error,
    mutate,
  };
}

export type { LeadStatusRecord };
