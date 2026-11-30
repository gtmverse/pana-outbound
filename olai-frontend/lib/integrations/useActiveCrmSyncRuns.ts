import useSWR from "swr";
import { integrationsClient } from "./client";
import type { CrmSyncRunStatus } from "./crmSync";

export function useActiveCrmSyncRuns(workspaceId: string | undefined) {
  const { data, mutate, isLoading } = useSWR(
    workspaceId ? ["active-crm-sync-runs", workspaceId] : null,
    () => integrationsClient.listActiveSyncRuns(workspaceId!),
    { refreshInterval: 3000 },
  );

  const runs = (data?.results ?? []) as CrmSyncRunStatus[];

  const getRunForProvider = (providerKey: string) => {
    const providerRuns = runs.filter((run) => run.provider_key === providerKey);
    return (
      providerRuns.find((run) => run.status === "running") ||
      providerRuns.find((run) => run.status === "queued") ||
      providerRuns[0]
    );
  };

  const hasActiveSync = runs.length > 0;

  return {
    runs,
    isLoading,
    mutate,
    getRunForProvider,
    hasActiveSync,
  };
}
