const MAILBOX_OAUTH_WS_KEY = "mailbox_oauth_workspace";
const MAILBOX_OAUTH_PROVIDER_KEY = "mailbox_oauth_provider";

export function storeMailboxOAuthSession(provider: string, workspaceId: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(MAILBOX_OAUTH_PROVIDER_KEY, provider);
  sessionStorage.setItem(MAILBOX_OAUTH_WS_KEY, workspaceId);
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
}

export function mailboxOAuthRedirectUri(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/auth/mailbox/callback`;
}
