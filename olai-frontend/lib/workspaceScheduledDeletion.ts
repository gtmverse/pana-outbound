type MembershipLike = {
  workspace?: string | null;
  workspace_deletion_scheduled_at?: string | null;
};

type MeLike = {
  active_workspace?: { id?: string | null } | null;
  memberships?: MembershipLike[];
};

/**
 * When the user has no active workspace but belongs to one or more workspaces
 * scheduled for deletion, send them to the informational page.
 */
export function getWorkspaceScheduledDeletionRedirect(
  me: MeLike | null | undefined,
): string | null {
  if (!me?.memberships?.length) return null;
  if (me.active_workspace?.id) return null;

  const scheduledMemberships = me.memberships.filter(
    (membership) => membership.workspace_deletion_scheduled_at,
  );
  if (scheduledMemberships.length === 0) return null;

  const scheduledAt = scheduledMemberships[0].workspace_deletion_scheduled_at;
  if (!scheduledAt) return null;

  return `/workspace-scheduled-deletion?date=${encodeURIComponent(scheduledAt)}`;
}
