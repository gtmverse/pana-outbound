import apiClient from "@/lib/apiClient";

export type ExpenseExportQueryParams = Record<
  string,
  string | number | string[] | undefined
>;

export function buildExpenseExportParams(options: {
  search?: string;
  ordering?: string;
  filters?: Record<string, string>;
  flt?: string[];
}): ExpenseExportQueryParams {
  const { search, ordering, filters = {}, flt } = options;

  const params: ExpenseExportQueryParams = {};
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
    filename ?? `expenses-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/** Export all expenses matching current list filters (ignores pagination). */
export async function downloadAllMatchingExpensesCsv(
  workspaceId: string,
  params: ExpenseExportQueryParams,
): Promise<void> {
  const blob = await apiClient.getBlob(`/v1/${workspaceId}/expenses/export/`, {
    params,
  });
  triggerCsvDownload(blob);
}

/** Export explicitly selected expense IDs (works across pages). */
export async function downloadSelectedExpensesCsv(
  workspaceId: string,
  expenseIds: string[],
): Promise<void> {
  if (!expenseIds.length) {
    throw new Error("No expenses selected");
  }
  const blob = await apiClient.postBlob(`/v1/${workspaceId}/expenses/export/`, {
    expense_ids: expenseIds,
  });
  triggerCsvDownload(blob);
}
