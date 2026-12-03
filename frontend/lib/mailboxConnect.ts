import toast from "react-hot-toast";
import { apiClient } from "@/lib/apiClient";
import {
  clearMailboxOAuthSession,
  mailboxOAuthRedirectUri,
  storeMailboxOAuthSession,
} from "@/lib/mailboxOAuth";

export function mailboxOAuthProviderId(mailbox: {
  provider?: string;
}): string | null {
  const provider = (mailbox?.provider || "").toLowerCase();
  if (provider === "gmail") return "gmail";
  if (provider === "outlook") return "outlook";
  return null;
}

export async function startMailboxOAuthConnect(
  workspaceId: string,
  providerId: string,
  returnRel?: string,
): Promise<void> {
  storeMailboxOAuthSession(providerId, workspaceId, returnRel);
  const redirectUri = mailboxOAuthRedirectUri();
  const { auth_url } = await apiClient.connectMailbox(workspaceId, {
    provider: providerId,
    redirect_uri: redirectUri,
  });
  window.location.href = auth_url;
}

export async function reconnectOAuthMailbox(
  workspaceId: string,
  mailbox: { provider?: string },
): Promise<boolean> {
  const providerId = mailboxOAuthProviderId(mailbox);
  if (!providerId) {
    toast.error(
      "Reconnect is available for Gmail and Outlook. Update SMTP credentials in Manage.",
    );
    return false;
  }
  try {
    await startMailboxOAuthConnect(workspaceId, providerId);
    return true;
  } catch (err: any) {
    clearMailboxOAuthSession();
    toast.error(err?.message || "Failed to start reconnect");
    return false;
  }
}

export function senderPoolHasHealthyMailboxes(
  mailboxes: Array<{ id?: string; status?: string }> | undefined,
  senderPool: Array<{ mailbox_id?: string; id?: string }> | undefined,
): boolean {
  const pool = Array.isArray(senderPool) ? senderPool : [];
  if (pool.length === 0) return false;
  const byId = new Map(
    (mailboxes || []).map((m) => [String(m.id), m]),
  );
  return pool.every((entry) => {
    const mb = byId.get(String(entry.mailbox_id || entry.id));
    return mb?.status === "connected";
  });
}

export function unhealthyMailboxesInPool(
  mailboxes: Array<{ id?: string; status?: string; email_address?: string }>,
  senderPool: Array<{ mailbox_id?: string; id?: string }>,
) {
  const byId = new Map((mailboxes || []).map((m) => [String(m.id), m]));
  return (senderPool || [])
    .map((entry) => byId.get(String(entry.mailbox_id || entry.id)))
    .filter((mb) => mb && mb.status !== "connected");
}
