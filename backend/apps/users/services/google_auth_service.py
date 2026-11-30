"""Resolve or create users from verified Google ID token claims."""

from __future__ import annotations

from django.db import transaction

from apps.users.models import AuthProviderAccount, User
from apps.users.services.plan_segment import (
    PLAN_SEGMENT_INDIVIDUAL,
    apply_plan_segment,
)
from apps.workspaces.models import WorkspaceMembership
from apps.workspaces.services.domain_claim import domain_blocks_new_signup
from apps.workspaces.services.workspace_provision import (
    provision_workspace_for_user,
    resolve_company_name_for_user,
)


class DomainClaimedSignupError(Exception):
    def __init__(self, workspace_name: str | None):
        self.workspace_name = workspace_name
        super().__init__('domain_claimed')


class PublicSignupDisabledError(Exception):
    pass


def _profile_from_claims(claims: dict) -> dict:
    return {
        'name': claims.get('name', ''),
        'first_name': claims.get('given_name', ''),
        'last_name': claims.get('family_name', ''),
        'picture': claims.get('picture', ''),
    }


def _display_name(profile: dict, email: str) -> str:
    name = profile['name'] or f"{profile['first_name']} {profile['last_name']}".strip()
    return name or email.split('@')[0]


def _apply_profile_updates(user: User, profile: dict) -> bool:
    updated = False
    metadata = dict(user.metadata or {})
    picture = profile['picture']
    if picture and metadata.get('google_picture') != picture:
        metadata['google_picture'] = picture
        updated = True
    if profile['first_name'] and metadata.get('first_name') != profile['first_name']:
        metadata['first_name'] = profile['first_name']
        updated = True
    if profile['last_name'] and metadata.get('last_name') != profile['last_name']:
        metadata['last_name'] = profile['last_name']
        updated = True
    if updated:
        user.metadata = metadata
    if not user.name and _display_name(profile, user.email):
        user.name = _display_name(profile, user.email)
        updated = True
    if updated:
        user.save()
    return updated


@transaction.atomic
def resolve_user_from_google_claims(
    claims: dict,
    *,
    skip_domain_block: bool = False,
) -> tuple[User, bool]:
    """
    Find or create a user for Google sign-in.

    Lookup order:
    1. provider=google + provider_account_id=sub
    2. existing user by verified email → link Google account
    3. new user (blocked when an Events workspace has claimed the domain; Events Google signup also blocks any claimed domain)
    """
    sub = claims['sub']
    email = claims['email'].strip().lower()
    profile = _profile_from_claims(claims)

    provider_account = (
        AuthProviderAccount.objects.select_for_update()
        .filter(
            provider=AuthProviderAccount.PROVIDER_GOOGLE,
            provider_account_id=sub,
        )
        .select_related('user')
        .first()
    )
    if provider_account:
        user = provider_account.user
        _apply_profile_updates(user, profile)
        return user, False

    user = User.objects.filter(email=email).first()
    if user:
        AuthProviderAccount.objects.create(
            user=user,
            provider=AuthProviderAccount.PROVIDER_GOOGLE,
            provider_account_id=sub,
        )
        if not user.is_email_verified:
            user.is_email_verified = True
            user.save(update_fields=['is_email_verified', 'updated_at'])
        _apply_profile_updates(user, profile)
        return user, False

    # Olai still blocks a domain that an Events workspace has claimed.
    blocked, workspace = domain_blocks_new_signup(
        email,
        events_workspace_only=skip_domain_block,
    )
    if blocked:
        raise DomainClaimedSignupError(workspace.name if workspace else None)

    from apps.users.services.signup_access import is_public_signup_allowed

    # Google self-serve defaults to individual; team intent is synced from signup query.
    if not is_public_signup_allowed(plan_segment="individual"):
        raise PublicSignupDisabledError()

    user = User.objects.create(
        email=email,
        name=_display_name(profile, email),
        is_email_verified=True,
        is_signup_completed=False,
        metadata={
            'first_name': profile['first_name'],
            'last_name': profile['last_name'],
            'google_picture': profile['picture'],
        },
    )
    AuthProviderAccount.objects.create(
        user=user,
        provider=AuthProviderAccount.PROVIDER_GOOGLE,
        provider_account_id=sub,
    )

    workspace = None
    if not WorkspaceMembership.objects.filter(user=user, is_active=True).exists():
        from apps.onboarding.models import OnboardingSession
        from django.utils import timezone as tz

        company_name = resolve_company_name_for_user(user)
        session, _ = OnboardingSession.objects.update_or_create(
            user=user,
            defaults={
                "company_name": company_name,
                "company_created_at": tz.now(),
            },
        )
        workspace, _ = provision_workspace_for_user(
            user,
            company_name,
            session=session,
            assign_domain_claim=True,
        )

    # Google signup has no query extras; default individual. Frontend may sync
    # team intent from /signup?plan=team before onboarding completes.
    apply_plan_segment(user, PLAN_SEGMENT_INDIVIDUAL, workspace=workspace)

    return user, True
