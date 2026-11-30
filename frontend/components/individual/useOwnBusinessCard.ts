import useSWR from "swr";
import type { BusinessCard } from "@/components/business-cards/types";
import apiClient from "@/lib/apiClient";
import { getMeUserId } from "@/lib/meProfile";

export function useOwnBusinessCard(workspaceId?: string) {
  const { data: userProfile } = useSWR(
    "user-profile",
    () => apiClient.getMe(),
    { revalidateOnFocus: false },
  );
  const currentUserId = getMeUserId(userProfile);
  const currentUserEmail =
    typeof userProfile?.user?.email === "string"
      ? userProfile.user.email
      : "";

  const { data, isLoading, mutate } = useSWR(
    workspaceId ? ["individual-business-card", workspaceId] : null,
    () =>
      apiClient.get(
        `/v1/users/workspaces/${workspaceId}/business-cards/batch/`,
      ) as Promise<BusinessCard[]>,
    { revalidateOnFocus: false },
  );

  const cards = Array.isArray(data) ? data : [];
  const mine = cards.filter((row) => String(row.user) === String(currentUserId));
  // Only the user's own card: admins also receive teammates' cards from this endpoint.
  const card = mine.find((row) => row.is_default) || mine[0] || null;

  return {
    card,
    cards,
    isLoading: Boolean(workspaceId) && isLoading && data === undefined,
    mutate,
    currentUserId,
    currentUserEmail,
  };
}
