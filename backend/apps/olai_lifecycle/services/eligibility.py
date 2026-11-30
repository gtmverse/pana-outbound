"""Who is an Olai lifecycle user, and whether each email should go out right now."""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from urllib.parse import quote

from django.utils import timezone

from apps.olai_lifecycle.models import LifecycleEmailSend, ProductSignal
from apps.olai_lifecycle.services.config import release_cutoff
from apps.users.services.plan_segment import (
    PLAN_SEGMENT_INDIVIDUAL,
    get_plan_segment_from_metadata,
)

REMINDER_DELAY = dt.timedelta(hours=24)
# A reminder still unsent this long after signup (outage, late HubSpot setup)
# is dropped rather than sent days late.
REMINDER_MAX_AGE = dt.timedelta(hours=72)

TRIAL_STATUSES = frozenset({'trialing', 'in_trial'})
# Paid access still granted while Stripe retries a failed renewal (past_due).
PAID_STATUSES = frozenset({'active', 'past_due', 'non_renewing'})

RESUME_ONBOARDING = 'onboarding'
RESUME_PAYMENT = 'payment'


@dataclass(frozen=True)
class AccessState:
    paid: bool
    trial: bool
    # On the Pana Olai Free plan (OLAI_FREE_PLAN_ENABLED): usable without paying.
    free: bool = False

    @property
    def active(self) -> bool:
        return self.paid or self.trial or self.free


@dataclass(frozen=True)
class Decision:
    send: bool
    reason: str
    resume_step: str = ''
    resume_url: str = ''


def is_olai_segment(user) -> bool:
    return get_plan_segment_from_metadata(getattr(user, 'metadata', None)) == PLAN_SEGMENT_INDIVIDUAL


def olai_workspace_for(user):
    """The individual workspace this user owns (Olai has one per account)."""
    from apps.workspaces.models import WorkspaceMembership

    membership = (
        WorkspaceMembership.objects.filter(
            user=user,
            is_active=True,
            workspace__owner=user,
        )
        .select_related('workspace')
        .order_by('-created_at')
        .first()
    )
    return membership.workspace if membership else None


def access_state(workspace, *, now=None) -> AccessState:
    if workspace is None:
        return AccessState(paid=False, trial=False)
    now = now or timezone.now()
    status = (getattr(workspace, 'subscription_status', '') or '').strip().lower()
    from django.conf import settings

    free = bool(getattr(settings, 'OLAI_FREE_PLAN_ENABLED', False))
    if status in TRIAL_STATUSES:
        trial_end = getattr(workspace, 'subscription_trial_end', None)
        return AccessState(
            paid=False, trial=trial_end is None or trial_end > now, free=free
        )
    return AccessState(paid=status in PAID_STATUSES, trial=False, free=free)


def has_signal(user, signal_type: str) -> bool:
    return ProductSignal.objects.filter(user=user, signal_type=signal_type).exists()


def onboarding_completed(user) -> bool:
    from apps.onboarding.models import OnboardingSession

    return OnboardingSession.objects.filter(user=user, is_completed=True).exists()


def lifecycle_exclusion(user, workspace=None) -> str:
    """
    Empty string when the user is in scope; otherwise the exclusion reason.

    Only accounts that completed an Olai self-serve signup (email or Google)
    on or after the release cutoff are in scope. That leaves out failed
    signups, existing-account attempts, invited members, Events/team users
    and domain access requests, none of which record ``signup_completed``.
    """
    cutoff = release_cutoff()
    if cutoff is None:
        return 'no_release_cutoff'
    if not user.is_active or user.deleted_at or user.deletion_scheduled_at:
        return 'account_inactive'
    if user.created_at < cutoff:
        return 'before_release_cutoff'
    if not is_olai_segment(user):
        return 'not_olai'
    if (user.metadata or {}).get('workspace_onboarding_exempt'):
        return 'onboarding_exempt'
    if not has_signal(user, ProductSignal.SIGNUP_COMPLETED):
        return 'no_olai_signup'
    from apps.billing.services.subscription_access import workspace_plan_segment

    workspace = workspace if workspace is not None else olai_workspace_for(user)
    if workspace is None:
        return 'no_olai_workspace'
    if workspace_plan_segment(workspace) != PLAN_SEGMENT_INDIVIDUAL:
        return 'not_olai'
    if workspace.deletion_scheduled_at:
        return 'account_inactive'
    return ''


def resume_url_for(step: str = '') -> str:
    """
    Login-gated deep link: no token in the URL. Signed-in users go straight
    on; others sign in first and are returned via ?next=.

    Without a step this is the generic link the HubSpot email uses; the
    onboarding page then resumes at ``resume_step_for`` on load.
    """
    from common.frontend_origin import individual_frontend_origin

    path = {
        RESUME_PAYMENT: '/onboarding?step=2',
        RESUME_ONBOARDING: '/onboarding?step=1',
    }.get(step, '/onboarding')
    return f'{individual_frontend_origin()}/login?next={quote(path, safe="")}'


def resume_step_for(user, workspace=None, *, now=None) -> str:
    """Unfinished stage: 'payment', 'onboarding', or '' once fully activated."""
    workspace = workspace if workspace is not None else olai_workspace_for(user)
    complete = onboarding_completed(user)
    access = access_state(workspace, now=now)
    if complete and access.active:
        return ''
    if access.active:
        # Paid or trialing but never finished onboarding.
        return RESUME_ONBOARDING
    if complete or has_signal(user, ProductSignal.ONBOARDING_CARD_STEP_DONE):
        return RESUME_PAYMENT
    return RESUME_ONBOARDING


def evaluate_welcome(user, *, now=None) -> Decision:
    workspace = olai_workspace_for(user)
    excluded = lifecycle_exclusion(user, workspace)
    if excluded:
        return Decision(False, excluded)
    if not onboarding_completed(user):
        return Decision(False, 'onboarding_incomplete')
    if not access_state(workspace, now=now).active:
        return Decision(False, 'no_paid_access_or_trial')
    if not has_signal(user, ProductSignal.FIRST_PRODUCT_ENTRY):
        return Decision(False, 'no_first_product_entry')
    return Decision(True, 'activated')


def evaluate_reminder(user, *, now=None) -> Decision:
    """
    24h after account creation: send if onboarding is incomplete OR neither
    paid access nor a valid trial is active. Link to the unfinished step.
    """
    now = now or timezone.now()
    workspace = olai_workspace_for(user)
    excluded = lifecycle_exclusion(user, workspace)
    if excluded:
        return Decision(False, excluded)
    if user.created_at + REMINDER_DELAY > now:
        return Decision(False, 'not_due')
    if user.created_at + REMINDER_MAX_AGE < now:
        return Decision(False, 'reminder_window_passed')

    step = resume_step_for(user, workspace, now=now)
    if not step:
        return Decision(False, 'activated')
    return Decision(True, f'incomplete_{step}', step, resume_url_for(step))


def evaluate(email_type: str, user, *, now=None) -> Decision:
    if email_type == LifecycleEmailSend.WELCOME:
        return evaluate_welcome(user, now=now)
    if email_type == LifecycleEmailSend.INCOMPLETE_SIGNUP:
        return evaluate_reminder(user, now=now)
    return Decision(False, 'unknown_email_type')
