"""
Approve / decline workspace domain access requests (shared by email tokens and in-app UI).
"""

from django.conf import settings
from django.utils import timezone

from apps.workspaces.models import WorkspaceAccessRequest, WorkspaceMembership

ACCESS_REQUEST_INVITE_ROLES = frozenset(
    {"admin", "event_manager", "sales_rep", "finance", "viewer"}
)


def expire_access_request_if_needed(req: WorkspaceAccessRequest) -> bool:
    """Returns True if still pending and not past expires_at."""
    if req.status != WorkspaceAccessRequest.STATUS_PENDING:
        return False
    if req.expires_at >= timezone.now():
        return True
    req.status = WorkspaceAccessRequest.STATUS_EXPIRED
    req.save(update_fields=["status", "updated_at"])
    return False


def workspace_domain_access_notification_emails(workspace) -> list[str]:
    """Distinct recipient inboxes for new domain access request notifications."""
    scope = getattr(workspace, "domain_access_notify_scope", None) or "owner_only"
    emails: list[str] = []
    seen: set[str] = set()

    def add(addr: str | None) -> None:
        if not addr:
            return
        raw = addr.strip()
        if not raw:
            return
        low = raw.lower()
        if low in seen:
            return
        seen.add(low)
        emails.append(raw)

    if scope == "all_admins":
        qs = WorkspaceMembership.objects.filter(
            workspace=workspace,
            role="admin",
            is_active=True,
            user__isnull=False,
        ).select_related("user")
        for m in qs:
            if m.user and m.user.email:
                add(m.user.email)
        return emails

    owner = workspace.owner
    if owner and owner.email:
        add(owner.email)
    return emails


def approve_workspace_access_request(
    req: WorkspaceAccessRequest,
    *,
    invited_by_user,
    role: str = "viewer",
) -> dict:
    from apps.workspaces.services.workspace_invite import (
        invitation_email_succeeded,
        invite_email_to_workspace,
    )

    if role not in ACCESS_REQUEST_INVITE_ROLES:
        return {"ok": False, "error": "Invalid role.", "code": "invalid_role"}

    if not expire_access_request_if_needed(req):
        if req.status == WorkspaceAccessRequest.STATUS_EXPIRED:
            return {
                "ok": False,
                "error": "This request has expired.",
                "code": "expired",
            }
        return {"ok": False, "error": "Already processed.", "code": "already_processed"}

    if not invited_by_user:
        return {"ok": False, "error": "Missing acting user.", "code": "bad_actor"}

    if not getattr(settings, "RESEND_API_KEY", None):
        return {"ok": False, "error": "Email is not configured.", "code": "no_email"}

    ws = req.workspace
    outcome = invite_email_to_workspace(
        ws, invited_by_user, req.requester_email, role
    )
    if not outcome.get("ok"):
        return {
            "ok": False,
            "error": outcome.get("error", "Could not create invitation."),
            "code": outcome.get("code"),
        }
    if not invitation_email_succeeded(outcome.get("send_result")):
        return {
            "ok": False,
            "error": "Invitation email failed to send.",
            "detail": (outcome.get("send_result") or {}).get("error"),
            "code": "invite_email_failed",
        }

    req.status = WorkspaceAccessRequest.STATUS_APPROVED
    req.processed_at = timezone.now()
    req.processed_by = invited_by_user
    req.save(update_fields=["status", "processed_at", "processed_by", "updated_at"])
    return {"ok": True}


def decline_workspace_access_request(req: WorkspaceAccessRequest) -> dict:
    from apps.workspaces.services.access_request_email import (
        send_domain_access_declined_email,
    )

    if not expire_access_request_if_needed(req):
        if req.status == WorkspaceAccessRequest.STATUS_EXPIRED:
            return {"ok": False, "error": "Expired.", "code": "expired"}
        return {"ok": False, "error": "Already processed.", "code": "already_processed"}

    req.status = WorkspaceAccessRequest.STATUS_DECLINED
    req.processed_at = timezone.now()
    req.save(update_fields=["status", "processed_at", "updated_at"])

    if getattr(settings, "RESEND_API_KEY", None):
        send_domain_access_declined_email(
            to_email=req.requester_email,
            workspace_name=req.workspace.name,
        )
    return {"ok": True}
