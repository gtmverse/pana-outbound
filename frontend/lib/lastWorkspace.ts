const LAST_WORKSPACE_STORAGE_KEY = "event_mgmt_last_workspace_id";

/** Last workspace the user opened (client-only preference for /users/ and post-login routing). */
export function getLastWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const id = localStorage.getItem(LAST_WORKSPACE_STORAGE_KEY);
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function setLastWorkspaceId(workspaceId: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, workspaceId);
  } catch {
    // ignore quota / private mode
  }
}

export function clearLastWorkspaceId(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(LAST_WORKSPACE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

type MembershipLike = { workspace?: string | null };

/**
 * Align stored preference with server-resolved active workspace when the user
 * was removed from a workspace or localStorage is otherwise stale.
 */
export function ensureLastWorkspaceValid(
  memberships: MembershipLike[],
  activeWorkspaceId: string | null | undefined,
): void {
  const memberIds = new Set(
    memberships
      .map((m) => m.workspace)
      .filter(Boolean)
      .map((id) => String(id)),
  );
  const stored = getLastWorkspaceId();

  if (stored && memberIds.has(stored)) {
    return;
  }

  if (activeWorkspaceId) {
    setLastWorkspaceId(String(activeWorkspaceId));
    return;
  }

  clearLastWorkspaceId();
}
