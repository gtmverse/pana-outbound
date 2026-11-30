import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { objectivesFromApi, type ApiObjective } from "@/lib/eventGoals";

export function useEventObjectives(workspaceId?: string | null) {
  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? `/v1/${workspaceId}/event-objectives/` : null,
    (url) => apiClient.fetch(url),
  );

  const objectives: ApiObjective[] = objectivesFromApi(data);

  return {
    objectives,
    isLoading,
    error,
    mutate,
  };
}
