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
    - Self-serve signup from the default /signup page
    """
    from apps.users.services.plan_segment import normalize_plan_segment

    if public_signup_enabled():
        return True
    if sales_allow:
        return True
    if normalize_plan_segment(plan) == "team" or normalize_plan_segment(plan_segment) == "team":
        return True
    if signup_access_key_valid(access_key):
        return True

    # Default /signup (no plan, no key) is self-serve and stays open.
    return True


def email_already_exists(user) -> dict:
    """409 payload when a completed account already uses this email."""
    message = "A user with this email already exists."
    return {
        "code": "EMAIL_ALREADY_EXISTS",
        "error": message,
        "detail": message,
        "name": (getattr(user, "name", None) or "").strip(),
        "workspace_name": None,
    }


SIGNUP_DISABLED_MESSAGE = (
    "Public signup is not available. Contact support for access, "
    "or use an invitation link."
)
