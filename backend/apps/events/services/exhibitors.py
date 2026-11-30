"""Exhibitor accounts, booth team invitations, sign-in and lead capture."""

from __future__ import annotations

import logging
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import authentication, exceptions

from apps.events.models.exhibitors import (
    EventExhibitor,
    ExhibitorAccount,
    ExhibitorAuthToken,
    ExhibitorLead,
    ExhibitorMembership,
    ExhibitorPasswordReset,
    generate_token,
    hash_token,
)
from apps.events.models.hosting import EventParticipant

logger = logging.getLogger(__name__)

TOKEN_LIFETIME = timedelta(days=30)
RESET_LIFETIME = timedelta(hours=1)
INVITE_LIFETIME = timedelta(days=14)
MIN_PASSWORD_LENGTH = 8
AUTH_KEYWORD = "Exhibitor"


class ExhibitorError(Exception):
    def __init__(self, message: str, code: str = "invalid"):
        super().__init__(message)
        self.message = message
        self.code = code


def normalize_email(value: str) -> str:
    return (value or "").strip().lower()


def validate_new_password(password: str) -> None:
    if len(password or "") < MIN_PASSWORD_LENGTH:
        raise ExhibitorError(
            f"Use at least {MIN_PASSWORD_LENGTH} characters for your password.",
            code="weak_password",
        )


def _share_base(workspace) -> str:
    from apps.qr.utils import get_public_share_base_url

    try:
        from apps.workspaces.services.public_host import get_workspace_share_base_url

        return get_workspace_share_base_url(workspace).rstrip("/")
    except Exception:
        return get_public_share_base_url().rstrip("/")


def invite_url(exhibitor: EventExhibitor, raw_token: str) -> str:
    return f"{_share_base(exhibitor.workspace)}/exhibitor/invite/{raw_token}"


def portal_url(exhibitor: EventExhibitor) -> str:
    return f"{_share_base(exhibitor.workspace)}/exhibitor/b/{exhibitor.booth_code}"


# ── Team invitations ────────────────────────────────────────────────────────


def _send_invite_email(membership: ExhibitorMembership, raw_token: str) -> None:
    exhibitor = membership.exhibitor
    try:
        from common.platform_email import send_platform_email

        send_platform_email(
            "exhibitor_invite",
            membership.account.email,
            {
                "exhibitor_name": exhibitor.company_name,
                "event_name": exhibitor.event.name,
                "organizer_name": getattr(exhibitor.workspace, "name", "") or "The organiser",
                "role": membership.get_role_display(),
                "invite_link": invite_url(exhibitor, raw_token),
                "invitee_email": membership.account.email,
            },
        )
    except Exception:
        logger.exception("Exhibitor invite email failed for membership %s", membership.id)


def _new_invite_token(membership: ExhibitorMembership) -> str:
    raw = generate_token()
    membership.invite_token_hash = hash_token(raw)
    membership.invited_at = timezone.now()
    membership.save(update_fields=["invite_token_hash", "invited_at"])
    return raw


@transaction.atomic
def invite_member(
    exhibitor: EventExhibitor,
    *,
    email: str,
    name: str = "",
    role: str = ExhibitorMembership.Role.STAFF,
    send_email: bool = True,
) -> tuple[ExhibitorMembership, str]:
    """Add someone to a booth team. Returns (membership, invite link)."""
    email = normalize_email(email)
    if not email:
        raise ExhibitorError("Enter an email address.", code="email_required")
    account, _ = ExhibitorAccount.objects.get_or_create(email=email, defaults={"name": name.strip()})
    if name.strip() and not account.name:
        account.name = name.strip()
        account.save(update_fields=["name", "updated_at"])
    membership, created = ExhibitorMembership.objects.get_or_create(
        account=account,
        exhibitor=exhibitor,
        defaults={"role": role},
    )
    if not created and membership.status == ExhibitorMembership.Status.ACTIVE:
        raise ExhibitorError("This person is already on the booth team.", code="already_member")
    if not created and membership.role != role:
        membership.role = role
        membership.save(update_fields=["role"])
    raw = _new_invite_token(membership)
    if send_email:
        transaction.on_commit(lambda: _send_invite_email(membership, raw))
    return membership, invite_url(exhibitor, raw)


def resend_invite(membership: ExhibitorMembership) -> str:
    if membership.status == ExhibitorMembership.Status.ACTIVE:
        raise ExhibitorError("This person has already joined.", code="already_member")
    raw = _new_invite_token(membership)
    _send_invite_email(membership, raw)
    return invite_url(membership.exhibitor, raw)


def membership_for_invite(raw_token: str) -> ExhibitorMembership:
    membership = (
        ExhibitorMembership.objects.select_related("account", "exhibitor", "exhibitor__event", "exhibitor__workspace")
        .filter(invite_token_hash=hash_token(raw_token))
        .exclude(invite_token_hash="")
        .first()
    )
    if membership is None:
        raise ExhibitorError("This invitation link is no longer valid.", code="invite_invalid")
    if membership.invited_at and membership.invited_at < timezone.now() - INVITE_LIFETIME:
        raise ExhibitorError(
            "This invitation has expired. Ask the organiser to send a new one.",
            code="invite_expired",
        )
    return membership


@transaction.atomic
def accept_invite(raw_token: str, *, name: str = "", password: str = "") -> ExhibitorAccount:
    """Join the booth. New accounts set a password; existing ones confirm theirs."""
    membership = membership_for_invite(raw_token)
    account = membership.account
    if not account.is_active:
        raise ExhibitorError("This account is disabled.", code="account_disabled")
    if account.has_password:
        if not account.check_password(password):
            raise ExhibitorError(
                "You already have an exhibitor account. Enter its password to join this booth.",
                code="password_mismatch",
            )
    else:
        validate_new_password(password)
        account.set_password(password)
    if name.strip():
        account.name = name.strip()[:200]
    account.save(update_fields=["password", "name", "updated_at"])
    membership.status = ExhibitorMembership.Status.ACTIVE
    membership.accepted_at = timezone.now()
    membership.invite_token_hash = ""
    membership.save(update_fields=["status", "accepted_at", "invite_token_hash"])
    return account


# ── Sign-in ─────────────────────────────────────────────────────────────────


def authenticate_account(email: str, password: str) -> ExhibitorAccount:
    account = ExhibitorAccount.objects.filter(email=normalize_email(email), is_active=True).first()
    if account is None or not account.check_password(password or ""):
        raise ExhibitorError("Email or password is incorrect.", code="invalid_credentials")
    if not account.memberships.filter(status=ExhibitorMembership.Status.ACTIVE).exists():
        raise ExhibitorError(
            "You're not on any booth team yet. Use the invitation link from your email.",
            code="no_booths",
        )
    return account


def issue_auth_token(account: ExhibitorAccount) -> str:
    raw = generate_token()
    ExhibitorAuthToken.objects.create(
        account=account,
        key_hash=hash_token(raw),
        expires_at=timezone.now() + TOKEN_LIFETIME,
    )
    account.last_login_at = timezone.now()
    account.save(update_fields=["last_login_at"])
    return raw


def revoke_auth_token(raw: str) -> None:
    ExhibitorAuthToken.objects.filter(key_hash=hash_token(raw)).delete()


class ExhibitorTokenAuthentication(authentication.BaseAuthentication):
    """`Authorization: Exhibitor <token>` — sets request.user to an ExhibitorAccount."""

    def authenticate(self, request):
        header = authentication.get_authorization_header(request).decode("utf-8", "ignore").split()
        if not header or header[0] != AUTH_KEYWORD:
            return None
        if len(header) != 2:
            raise exceptions.AuthenticationFailed("Invalid sign-in token.")
        token = (
            ExhibitorAuthToken.objects.select_related("account")
            .filter(key_hash=hash_token(header[1]), expires_at__gt=timezone.now())
            .first()
        )
        if token is None or not token.account.is_active:
            raise exceptions.AuthenticationFailed("Your session has ended. Please sign in again.")
        now = timezone.now()
        if token.last_used_at is None or now - token.last_used_at > timedelta(minutes=5):
            ExhibitorAuthToken.objects.filter(pk=token.pk).update(last_used_at=now)
        return token.account, token

    def authenticate_header(self, request):
        return AUTH_KEYWORD


# ── Password reset ──────────────────────────────────────────────────────────


def request_password_reset(email: str) -> None:
    """Email a reset link when the account exists. Silent otherwise."""
    account = ExhibitorAccount.objects.filter(email=normalize_email(email), is_active=True).first()
    if account is None or not account.has_password:
        return
    raw = generate_token()
    ExhibitorPasswordReset.objects.create(
        account=account,
        token_hash=hash_token(raw),
        expires_at=timezone.now() + RESET_LIFETIME,
    )
    membership = account.memberships.select_related("exhibitor__workspace").first()
    base = _share_base(membership.exhibitor.workspace) if membership else _share_base(None)
    try:
        from common.platform_email import send_platform_email

        send_platform_email(
            "exhibitor_password_reset",
            account.email,
            {"reset_link": f"{base}/exhibitor/reset/{raw}"},
        )
    except Exception:
        logger.exception("Exhibitor password reset email failed for %s", account.id)


@transaction.atomic
def reset_password(raw_token: str, new_password: str) -> ExhibitorAccount:
    reset = (
        ExhibitorPasswordReset.objects.select_for_update()
        .select_related("account")
        .filter(token_hash=hash_token(raw_token), used_at__isnull=True, expires_at__gt=timezone.now())
        .first()
    )
    if reset is None:
        raise ExhibitorError("This reset link has expired. Request a new one.", code="reset_invalid")
    validate_new_password(new_password)
    account = reset.account
    account.set_password(new_password)
    account.save(update_fields=["password", "updated_at"])
    reset.used_at = timezone.now()
    reset.save(update_fields=["used_at"])
    # Sign out everywhere else.
    ExhibitorAuthToken.objects.filter(account=account).delete()
    return account


# ── Booth access ────────────────────────────────────────────────────────────


def active_membership(account: ExhibitorAccount, booth_code: str) -> ExhibitorMembership:
    membership = (
        ExhibitorMembership.objects.select_related("exhibitor", "exhibitor__event", "exhibitor__workspace")
        .filter(
            account=account,
            exhibitor__booth_code=(booth_code or "").strip().lower(),
            status=ExhibitorMembership.Status.ACTIVE,
        )
        .first()
    )
    if membership is None:
        raise exceptions.NotFound("Booth not found.")
    return membership


# ── Leads ───────────────────────────────────────────────────────────────────

_SCANNABLE = (EventParticipant.Status.REGISTERED, EventParticipant.Status.CHECKED_IN)


def capture_lead_from_code(
    exhibitor: EventExhibitor,
    code: str,
    *,
    account: ExhibitorAccount | None = None,
) -> tuple[ExhibitorLead, bool]:
    """Scan an attendee ticket into a booth lead. Returns (lead, created)."""
    if not exhibitor.lead_capture_enabled:
        raise ExhibitorError("Lead capture is turned off for this booth.", code="capture_disabled")
    from apps.events.services.hosting import resolve_participant_code

    participant = resolve_participant_code(exhibitor.event, code)
    if participant is None:
        raise ExhibitorError("No attendee matches this code.", code="unknown_code")
    if participant.status not in _SCANNABLE:
        raise ExhibitorError("This ticket isn't active.", code="inactive_ticket")
    existing = ExhibitorLead.objects.filter(exhibitor=exhibitor, participant=participant).first()
    if existing:
        return existing, False
    try:
        lead = ExhibitorLead.objects.create(
            exhibitor=exhibitor,
            event=exhibitor.event,
            participant=participant,
            captured_by=account,
            first_name=participant.first_name,
            last_name=participant.last_name,
            email=participant.email,
            phone=participant.phone,
            company=participant.company,
            job_title=participant.job_title,
            source=ExhibitorLead.Source.SCAN,
        )
    except IntegrityError:
        return ExhibitorLead.objects.get(exhibitor=exhibitor, participant=participant), False
    return lead, True


def booth_stats(exhibitor: EventExhibitor) -> dict:
    from django.db.models import Count

    leads = ExhibitorLead.objects.filter(exhibitor=exhibitor)
    by_rating = dict(leads.values_list("rating").annotate(n=Count("id")).values_list("rating", "n"))
    return {
        "leads": leads.count(),
        "hot": by_rating.get("hot", 0),
        "warm": by_rating.get("warm", 0),
        "cold": by_rating.get("cold", 0),
        "team": exhibitor.memberships.filter(status=ExhibitorMembership.Status.ACTIVE).count(),
    }
