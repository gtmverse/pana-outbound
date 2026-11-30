import apiClient from "@/lib/apiClient";

export type LeadExportQueryParams = Record<
  string,
  string | number | string[] | undefined
>;

export function buildLeadExportParams(options: {
  search?: string;
  ordering?: string;
  filters?: Record<string, string>;
  flt?: string[];
}): LeadExportQueryParams {
  const { search, ordering, filters = {}, flt } = options;

  const params: LeadExportQueryParams = {};
  if (search?.trim()) params.search = search.trim();
  if (ordering) params.ordering = ordering;

  for (const [key, value] of Object.entries(filters)) {
    if (value && value !== "all") {
      params[key] = value;
    }
  }
  if (Array.isArray(flt) && flt.length > 0) {
    params.flt = flt;
  }

  return params;
}

function triggerCsvDownload(blob: Blob, filename?: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download =
    filename ?? `leads-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/** Export all leads matching current list filters (ignores pagination). */
export async function downloadAllMatchingLeadsCsv(
  workspaceId: string,
  params: LeadExportQueryParams,
): Promise<void> {
  const blob = await apiClient.getBlob(`/v1/${workspaceId}/leads/export/`, {
    params,
  });
  triggerCsvDownload(blob);
}

/** Export explicitly selected lead IDs (works across pages). */
export async function downloadSelectedLeadsCsv(
  workspaceId: string,
  leadIds: string[],
): Promise<void> {
  if (!leadIds.length) {
    throw new Error("No leads selected");
  }
  const blob = await apiClient.postBlob(`/v1/${workspaceId}/leads/export/`, {
    lead_ids: leadIds,
  });
  triggerCsvDownload(blob);
}
