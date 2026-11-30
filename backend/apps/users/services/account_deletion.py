"""Account deletion eligibility, scheduling, cancellation, and execution."""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.db import transaction
from django.utils import timezone

from apps.users.models import OTP, User
from apps.users.services.otp_service import (
    generate_otp_code,
    send_account_deletion_cancelled_email,
    send_account_deletion_executed_email,
    send_account_deletion_scheduled_email,
    send_deletion_verification_otp_email,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)

GRACE_PERIOD_DAYS = 7


def get_grace_period_days() -> int:
    return int(getattr(settings, 'ACCOUNT_DELETION_GRACE_PERIOD_DAYS', GRACE_PERIOD_DAYS))


def get_deletion_warnings() -> list[str]:
    return [
        'Your profile, business cards, and personal data will be permanently deleted.',
        'Events and leads you created will remain but will be anonymised.',
        'Active subscriptions on workspaces you own will be cancelled.',
    ]


def _active_memberships(user):
    return WorkspaceMembership.objects.filter(
        user=user,
        is_active=True,
        invite_token__isnull=True,
    ).select_related('workspace')


def _member_count(workspace_id) -> int:
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        is_active=True,
        invite_token__isnull=True,
        user__isnull=False,
    ).count()


def _other_admins_exist(workspace_id, user_id) -> bool:
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        is_active=True,
        invite_token__isnull=True,
        role='admin',
    ).exclude(user_id=user_id).exists()


def build_eligibility(user: User) -> dict:
    """Return eligibility payload for account deletion."""
    blockers: list[dict] = []
    warnings = get_deletion_warnings()

    if user.deletion_scheduled_at:
        return {
            'eligible': False,
            'blockers': [{
                'type': 'deletion_already_scheduled',
                'scheduled_at': user.deletion_scheduled_at.isoformat(),
                'action': 'cancel_deletion',
            }],
            'warnings': warnings,
            'auth_method': 'otp',
            'grace_period_days': get_grace_period_days(),
        }

    owned_workspaces = Workspace.objects.filter(owner=user)
    for ws in owned_workspaces:
        blockers.append({
            'type': 'workspace_owner',
            'workspace_id': str(ws.id),
            'workspace_name': ws.name,
            'has_other_admins': _other_admins_exist(ws.id, user.id),
            'action': 'transfer_ownership',
            'action_url': f'/events/{ws.id}/settings/team',
        })

    for membership in _active_memberships(user):
        if membership.role != 'admin':
            continue
        ws = membership.workspace
        if ws.owner_id == user.id:
            continue
        member_count = _member_count(ws.id)
        if member_count <= 1:
            continue
        if not _other_admins_exist(ws.id, user.id):
            blockers.append({
                'type': 'sole_admin',
                'workspace_id': str(ws.id),
                'workspace_name': ws.name,
                'member_count': member_count,
                'action': 'promote_admin_or_delete_workspace',
                'action_url': f'/events/{ws.id}/settings/team',
            })

    return {
        'eligible': len(blockers) == 0,
        'blockers': blockers,
        'warnings': warnings,
        'auth_method': 'otp',
        'grace_period_days': get_grace_period_days(),
    }


def send_deletion_otp(user: User) -> None:
    """Create and email a one-time code for account deletion confirmation."""
    email = user.email.strip().lower()
    OTP.objects.filter(
        email=email,
        purpose=OTP.PURPOSE_ACCOUNT_DELETION,
        used=False,
    ).update(used=True)

    otp_code = generate_otp_code()
    expires_at = timezone.now() + timedelta(minutes=10)
    OTP.objects.create(
        user=user,
        email=email,
        purpose=OTP.PURPOSE_ACCOUNT_DELETION,
        code=make_password(otp_code),
        expires_at=expires_at,
    )
    send_deletion_verification_otp_email(email, otp_code)


def verify_deletion_otp(user: User, raw_code: str) -> OTP | None:
    email = user.email.strip().lower()
    otp_list = OTP.objects.filter(
        email=email,
        purpose=OTP.PURPOSE_ACCOUNT_DELETION,
        used=False,
    ).order_by('-created_at')

    for otp in otp_list:
        if otp.is_valid() and otp.check_code(raw_code):
            return otp
    return None


def schedule_account_deletion(user: User, *, original_email: str) -> dict:
    """Schedule soft deletion after the grace period."""
    grace_days = get_grace_period_days()
    scheduled_at = timezone.now() + timedelta(days=grace_days)
    cancel_token = uuid.uuid4()

    user.deletion_scheduled_at = scheduled_at
    user.deletion_cancel_token = cancel_token
    user.is_active = False
    user.save(update_fields=[
        'deletion_scheduled_at',
        'deletion_cancel_token',
        'is_active',
        'updated_at',
    ])

    send_account_deletion_scheduled_email(
        original_email,
        scheduled_at=scheduled_at,
        cancel_token=str(cancel_token),
    )

    return {
        'scheduled_at': scheduled_at.isoformat(),
        'cancel_token': str(cancel_token),
        'grace_period_days': grace_days,
    }


def cancel_scheduled_deletion(*, cancel_token: str) -> User | None:
    """Cancel a pending account deletion using the email cancel token."""
    try:
        token_uuid = uuid.UUID(str(cancel_token))
    except (ValueError, TypeError):
        return None

    user = User.objects.filter(
        deletion_cancel_token=token_uuid,
        deletion_scheduled_at__isnull=False,
    ).first()
    if not user:
        return None

    original_email = user.email
    user.deletion_scheduled_at = None
    user.deletion_cancel_token = None
    user.is_active = True
    user.save(update_fields=[
        'deletion_scheduled_at',
        'deletion_cancel_token',
        'is_active',
        'updated_at',
    ])
    send_account_deletion_cancelled_email(original_email)
    return user


def _cancel_stripe_for_workspace(workspace: Workspace) -> None:
    sub_id = (workspace.stripe_subscription_id or '').strip()
    if not sub_id:
        return
    try:
        from apps.billing.services.stripe_service import cancel_workspace_subscription
        cancel_workspace_subscription(workspace)
    except Exception:
        logger.exception('Failed to cancel Stripe subscription for workspace %s', workspace.id)


def _delete_user_s3_assets(user: User) -> None:
    try:
        from apps.users.models import BusinessCard
        from apps.users.services.business_card_image_service import business_card_image_service

        for card in BusinessCard.objects.filter(user=user):
            try:
                business_card_image_service.delete_all_card_images(
                    str(card.id),
                    str(card.workspace_id),
                    image_url=card.image_url,
                )
            except Exception:
                logger.exception('Failed to delete business card images for card %s', card.id)
    except Exception:
        logger.exception('Failed S3 cleanup for user %s', user.id)


def _reassign_owned_events(user: User) -> None:
    from apps.events.models import Event

    for event in Event.objects.filter(owner=user).select_related('workspace'):
        ws = event.workspace
        fallback = None
        if ws.owner_id and ws.owner_id != user.id:
            fallback = ws.owner
        if not fallback:
            admin_membership = WorkspaceMembership.objects.filter(
                workspace=ws,
                role='admin',
                is_active=True,
                invite_token__isnull=True,
            ).exclude(user=user).select_related('user').first()
            if admin_membership and admin_membership.user:
                fallback = admin_membership.user
        if fallback:
            Event.objects.filter(pk=event.pk).update(owner=fallback)


def _anonymize_business_records(user: User) -> None:
    from apps.events.models.event import EventAssetGroup
    from apps.expenses.models import Expense
    from apps.leads.models import Lead
    from apps.onboarding.models import Company

    Lead.objects.filter(captured_by=user).update(captured_by=None)
    Lead.objects.filter(assigned_to=user).update(assigned_to=None)
    Expense.objects.filter(created_by=user).update(created_by=None)
    EventAssetGroup.objects.filter(created_by=user).update(created_by=None)
    Company.objects.filter(created_by=user).update(created_by=None)
    _reassign_owned_events(user)


def _revoke_integrations(user: User) -> None:
    try:
        from apps.integrations.models import Connection, ConnectionStatus

        Connection.objects.filter(
            created_by=user,
            provider_key='google-calendar',
        ).update(status=ConnectionStatus.DISCONNECTED)
        from apps.onboarding.models import CalendarConnection

        CalendarConnection.objects.filter(user=user, provider='google').delete()
    except Exception:
        logger.exception('Failed to revoke Google Calendar connections for user %s', user.id)


def execute_account_deletion(user_id, force=False) -> bool:
    """Permanently scrub user data. Called by Celery after grace period."""
    with transaction.atomic():
        user = User.objects.select_for_update().filter(id=user_id).first()
        if not user:
            return False

        if not force:
            if not user.deletion_scheduled_at:
                return False

            if user.deletion_scheduled_at > timezone.now():
                return False

        original_email = user.email
        scheduled_at = user.deletion_scheduled_at

        for ws in Workspace.objects.filter(owner=user):
            _cancel_stripe_for_workspace(ws)

        _revoke_integrations(user)
        _delete_user_s3_assets(user)
        _anonymize_business_records(user)

        WorkspaceMembership.objects.filter(
            invited_by=user,
            invite_token__isnull=False,
        ).delete()
        WorkspaceMembership.objects.filter(user=user).delete()

        from apps.users.models import AuthAudit
        AuthAudit.objects.create(
            user=user,
            event_type='account_deleted',
            meta={
                'scheduled_at': (
                    scheduled_at.isoformat()
                    if scheduled_at
                    else timezone.now().isoformat()
                ),
            },
        )

        metadata = dict(user.metadata or {})
        metadata.pop('profile_picture', None)
        metadata.pop('google_picture', None)
        metadata['first_name'] = ''
        metadata['last_name'] = ''
        metadata['bio'] = ''

        user.email = f'deleted_{user.id}@deleted.invalid'
        user.phone = None
        user.name = 'Deleted User'
        user.metadata = metadata
        user.is_active = False
        user.deletion_scheduled_at = None
        user.deletion_cancel_token = None
        user.deleted_at = timezone.now()
        user.set_unusable_password()
        user.delete()

    send_account_deletion_executed_email(original_email)
    return True


def process_due_account_deletions() -> dict:
    """Beat task entrypoint — execute all deletions past their scheduled date."""
    now = timezone.now()
    due_users = User.objects.filter(
        deletion_scheduled_at__isnull=False,
        deletion_scheduled_at__lte=now,
        deleted_at__isnull=True,
    )
    processed = 0
    for user in due_users:
        if execute_account_deletion(user.id):
            processed += 1
    return {'processed': processed}
