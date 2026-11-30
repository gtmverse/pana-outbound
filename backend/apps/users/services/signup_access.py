"""Gate public self-service signup behind feature flags."""

from django.conf import settings


def public_signup_enabled() -> bool:
    return bool(getattr(settings, "PUBLIC_SIGNUP_ENABLED", False))


def signup_access_key_valid(provided: str | None) -> bool:
    expected = (getattr(settings, "SIGNUP_ACCESS_KEY", "") or "").strip()
    if not expected:
        return False
    return (provided or "").strip() == expected


def is_public_signup_allowed(
    access_key: str | None = None,
    *,
    sales_allow: bool = False,
    plan: str | None = None,
    plan_segment: str | None = None,
) -> bool:
    """
    True when signup may proceed.

    - Open public signup flag
    - Sales / team links (sales_allow, plan=team)
    - Valid access key
    - Individual self-serve (default /signup → plan_segment individual)
    """
    from apps.users.services.plan_segment import (
        PLAN_SEGMENT_INDIVIDUAL,
        normalize_plan_segment,
        resolve_plan_segment_from_signup,
    )

    if public_signup_enabled():
        return True
    if sales_allow:
        return True
    if normalize_plan_segment(plan) == "team" or normalize_plan_segment(plan_segment) == "team":
        return True
    if signup_access_key_valid(access_key):
        return True

    segment = resolve_plan_segment_from_signup(
        plan=plan,
        plan_segment=plan_segment,
        sales_allow=sales_allow,
    )
    return segment == PLAN_SEGMENT_INDIVIDUAL


SIGNUP_DISABLED_MESSAGE = (
    "Public signup is not available. Contact support for access, "
    "or use an invitation link."
)
