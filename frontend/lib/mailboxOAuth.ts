const MAILBOX_OAUTH_WS_KEY = "mailbox_oauth_workspace";
const MAILBOX_OAUTH_PROVIDER_KEY = "mailbox_oauth_provider";
const MAILBOX_OAUTH_RETURN_KEY = "mailbox_oauth_return";

export function storeMailboxOAuthSession(
  provider: string,
  workspaceId: string,
  /** Workspace-relative path to return to, e.g. "/home". */
  returnRel?: string,
) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(MAILBOX_OAUTH_PROVIDER_KEY, provider);
  sessionStorage.setItem(MAILBOX_OAUTH_WS_KEY, workspaceId);
  if (returnRel && returnRel.startsWith("/") && !returnRel.startsWith("//")) {
    sessionStorage.setItem(MAILBOX_OAUTH_RETURN_KEY, returnRel);
  } else {
    sessionStorage.removeItem(MAILBOX_OAUTH_RETURN_KEY);
  }
}

export function readMailboxOAuthReturnRel(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(MAILBOX_OAUTH_RETURN_KEY);
}

export function readMailboxOAuthWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(MAILBOX_OAUTH_WS_KEY);
}

export function readMailboxOAuthProvider(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(MAILBOX_OAUTH_PROVIDER_KEY);
}

export function clearMailboxOAuthSession() {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(MAILBOX_OAUTH_PROVIDER_KEY);
  sessionStorage.removeItem(MAILBOX_OAUTH_WS_KEY);
  sessionStorage.removeItem(MAILBOX_OAUTH_RETURN_KEY);
}

export function mailboxOAuthRedirectUri(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/auth/mailbox/callback`;
}
