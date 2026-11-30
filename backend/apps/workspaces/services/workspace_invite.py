# event-management/backend/apps/workspaces/services/workspace_invite.py
"""
Create workspace membership invites and send invitation email.
Shared by the members invite API and onboarding completion.
"""
import logging
import uuid

from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.services.email_service import InvitationEmailService

logger = logging.getLogger(__name__)


def _workspace_branding(workspace):
    logo_url = None
    try:
        if getattr(workspace, "logo_id", None) and workspace.logo:
            logo_url = workspace.logo.preview_url
    except Exception:
        logo_url = None
    accent = (getattr(workspace, "accent_color", None) or "").strip()
    if not accent:
        accent = InvitationEmailService.DEFAULT_ACCENT
    return logo_url, accent


def invite_app_origin(workspace):
    """
    Olai workspaces: the Olai app origin for the invite link.
    Pana Outbound: None, so the link keeps using APP_DOMAIN as before.
    """
    from apps.billing.entitlements.olai import is_olai_workspace

    if not is_olai_workspace(workspace):
        return None
    from common.frontend_origin import individual_frontend_origin

    return individual_frontend_origin()


def _seat_limit_message(exc) -> str:
    if exc.limit == 1:
        return (
            'This plan includes 1 user and that seat is already taken. '
            'Upgrade to a team plan to invite more members.'
        )
    return exc.message


def _seat_quota_block(*, workspace, email: str, user=None):
    """
    If the plan's seats are already filled by active members, return an error
    dict; otherwise None.

    Pending invites are not counted here (they only claim a seat once accepted),
    so this blocks invitations that could never be redeemed rather than
    reserving capacity.
    """
    from apps.billing.entitlements import PlanGateError, assert_seats

    try:
        assert_seats(workspace, delta=1)
    except PlanGateError as exc:
        return {
            'ok': False,
            'error': _seat_limit_message(exc),
            'code': exc.code,
            'email': email,
            'send_result': None,
            'limit': exc.limit,
            'used': exc.used,
        }
    return None


def _occupies_seat(membership) -> bool:
    """
    True when the membership is already an active member or an outstanding
    invite, i.e. re-sending the invitation adds nobody new and needs no gate.
    """
    return bool(membership.is_active or membership.invite_token)


def invite_email_to_workspace(workspace, invited_by_user, email, role):
    """
    Create or update a pending membership and send the invitation email.

    Does not enforce admin permissions — callers must check.

    Returns:
        dict with keys: ok (bool), email (str), send_result (dict from Resend helper)
    """
    email = email.lower().strip()
    invite_token = uuid.uuid4()
    invited_by_name = invited_by_user.name or invited_by_user.email

    workspace = Workspace.objects.select_related("logo").get(pk=workspace.pk)

    try:
        user = User.objects.get(email=email)
        existing_membership = WorkspaceMembership.objects.filter(
            workspace=workspace,
            user=user,
        ).first()

        if existing_membership:
            if existing_membership.is_active and not existing_membership.invite_token:
                return {
                    "ok": False,
                    "error": "User is already a member of this workspace.",
                    "code": "already_member",
                    "email": email,
                    "send_result": None,
                }
            if not _occupies_seat(existing_membership):
                seat_block = _seat_quota_block(
                    workspace=workspace, email=email, user=user
                )
                if seat_block:
                    return seat_block
            existing_membership.invite_token = invite_token
            existing_membership.invited_by = invited_by_user
            existing_membership.role = role
            existing_membership.is_active = False
            existing_membership.save()
        else:
            seat_block = _seat_quota_block(workspace=workspace, email=email, user=user)
            if seat_block:
                return seat_block
            WorkspaceMembership.objects.create(
                workspace=workspace,
                user=user,
                role=role,
                invite_token=invite_token,
                invited_by=invited_by_user,
                is_active=False,
            )

    except User.DoesNotExist:
        existing_invitation = WorkspaceMembership.objects.filter(
            workspace=workspace,
            invited_email=email,
        ).first()

        if existing_invitation:
            if not _occupies_seat(existing_invitation):
                seat_block = _seat_quota_block(
                    workspace=workspace, email=email, user=None
                )
                if seat_block:
                    return seat_block
            existing_invitation.invite_token = invite_token
            existing_invitation.invited_by = invited_by_user
            existing_invitation.role = role
            existing_invitation.is_active = False
            existing_invitation.save()
        else:
            seat_block = _seat_quota_block(workspace=workspace, email=email, user=None)
            if seat_block:
                return seat_block
            WorkspaceMembership.objects.create(
                workspace=workspace,
                user=None,
                invited_email=email,
                role=role,
                invite_token=invite_token,
                invited_by=invited_by_user,
                is_active=False,
            )

    logo_url, accent_color = _workspace_branding(workspace)
    send_result = InvitationEmailService.send_invitation(
        to_email=email,
        workspace_name=workspace.name,
        invite_token=str(invite_token),
        invited_by_name=invited_by_name,
        role=role,
        logo_url=logo_url,
        accent_color=accent_color,
        app_origin=invite_app_origin(workspace),
    )
    return {"ok": True, "email": email, "send_result": send_result}


def resolve_invitation_target_email(invitation: WorkspaceMembership) -> str | None:
    """
    Email address to use for invite/resend flows.

    Prefer invited_email when set (original invite target for non-registered users),
    otherwise fall back to the linked user's email.
    """
    raw = invitation.invited_email or (
        invitation.user.email if invitation.user else None
    )
    if not raw:
        return None
    normalized = raw.strip().lower()
    return normalized or None


def invitation_email_succeeded(send_result):
    """True if Resend reported a successful send."""
    if not send_result:
        return False
    if isinstance(send_result, dict):
        if send_result.get("error"):
            return False
        return bool(send_result.get("id"))
    err = getattr(send_result, "error", None)
    if err:
        return False
    return bool(getattr(send_result, "id", None))
