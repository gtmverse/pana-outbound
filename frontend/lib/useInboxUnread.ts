import useSWR, { mutate as globalMutate } from "swr";
import { apiClient } from "@/lib/apiClient";
import { isEmailCampaignsUiEnabled } from "@/lib/emailCampaignsFeature";

export const INBOX_UNREAD_POLL_MS = 30_000;

/** Starts with "campaign-replies:" so the Inbox's bulk refreshes include it. */
export function inboxUnreadKey(workspaceId?: string | null) {
  return workspaceId ? `campaign-replies:${workspaceId}:unread-watch` : null;
}

export type InboxUnreadThread = {
  id: string;
  channel: "email" | "linkedin";
  lead?: { display_name?: string; email?: string } | null;
  subject?: string;
  snippet?: string;
  sequence_name?: string;
  last_inbound_at?: string | null;
};

/**
 * Unhandled campaign replies (email + LinkedIn), newest first.
 * One SWR key, so the sidebar badge and the notifier share a single poll.
 */
export function useInboxUnread(workspaceId?: string | null) {
  const enabled = isEmailCampaignsUiEnabled() && Boolean(workspaceId);
  const { data } = useSWR(
    enabled ? inboxUnreadKey(workspaceId) : null,
    () =>
      apiClient.getCampaignReplies(workspaceId, {
        needs_attention: "true",
        limit: 10,
      }),
    {
      refreshInterval: INBOX_UNREAD_POLL_MS,
      refreshWhenHidden: true,
      shouldRetryOnError: false,
      revalidateOnFocus: true,
    },
  );
  return {
    count: Number(data?.count) || 0,
    threads: ((data?.results as InboxUnreadThread[]) || []).filter(Boolean),
    loaded: data !== undefined,
  };
}

export function refreshInboxUnread(workspaceId?: string | null) {
  const key = inboxUnreadKey(workspaceId);
  if (key) globalMutate(key);
}

export function formatBadgeCount(n: number) {
  return n > 99 ? "99+" : String(n);
}
