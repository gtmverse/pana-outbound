"""Platform portal access — separate from workspace permissions and is_superuser."""

from __future__ import annotations

from django.conf import settings
from django.db.utils import ProgrammingError
from rest_framework.exceptions import PermissionDenied

from apps.platform.models.platform_admin import ROLE_RANK, PlatformAdmin, PlatformAdminRole


def _bootstrap_emails() -> set[str]:
    raw = getattr(settings, "PLATFORM_ADMIN_EMAILS", "") or ""
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def is_platform_portal_enabled() -> bool:
    return bool(getattr(settings, "PLATFORM_ADMIN_PORTAL_ENABLED", True))


def get_platform_admin_record(user) -> PlatformAdmin | None:
    if not user or not getattr(user, "is_authenticated", False):
        return None
    if not is_platform_portal_enabled():
        return None
    email = (getattr(user, "email", "") or "").strip().lower()
    if email and email in _bootstrap_emails():
        return PlatformAdmin(
            user=user,
            role=PlatformAdminRole.ADMIN,
            is_active=True,
        )
    try:
        record = PlatformAdmin.objects.select_related("user").filter(user=user).first()
    except ProgrammingError:
        # Migrations not applied yet — treat as no portal access.
        return None
    if record is None:
        return None
    if not record.is_active:
        return None
    return record


def is_platform_portal_user(user) -> bool:
    return get_platform_admin_record(user) is not None


def get_platform_role(user) -> str | None:
    record = get_platform_admin_record(user)
    return record.role if record else None


def role_meets_minimum(role: str, minimum: str) -> bool:
    return ROLE_RANK.get(role, 0) >= ROLE_RANK.get(minimum, 0)


def require_platform_role(user, minimum_role: str = PlatformAdminRole.VIEWER) -> PlatformAdmin:
    if not is_platform_portal_enabled():
        raise PermissionDenied("Platform portal is not enabled.")
    record = get_platform_admin_record(user)
    if record is None:
        raise PermissionDenied("You do not have platform portal access.")
    if not role_meets_minimum(record.role, minimum_role):
        raise PermissionDenied("Insufficient platform portal permissions.")
    return record


def platform_access_payload(user) -> dict:
    record = get_platform_admin_record(user)
    if record is None:
        return {
            "has_access": False,
            "role": None,
            "portal_enabled": is_platform_portal_enabled(),
        }
    return {
        "has_access": True,
        "role": record.role,
        "portal_enabled": is_platform_portal_enabled(),
        "from_env_bootstrap": not getattr(record, "pk", None),
    }
