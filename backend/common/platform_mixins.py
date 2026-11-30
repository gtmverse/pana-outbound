from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission, IsAuthenticated

from apps.platform.models.platform_admin import PlatformAdminRole
from common.platform_permissions import is_platform_portal_enabled, require_platform_role


class PlatformPortalEnabledPermission(BasePermission):
    def has_permission(self, request, view):
        return is_platform_portal_enabled()


class PlatformAdminPermission(BasePermission):
    """Require authenticated user with platform portal access."""

    minimum_role = PlatformAdminRole.VIEWER

    def has_permission(self, request, view):
        if not is_platform_portal_enabled():
            return False
        if not request.user or not request.user.is_authenticated:
            return False
        minimum = getattr(view, "platform_minimum_role", self.minimum_role)
        try:
            require_platform_role(request.user, minimum)
        except PermissionDenied:
            return False
        return True


class PlatformAdminMixin:
    """Mixin for platform-scoped API views under /api/v1/platform/."""

    permission_classes = [IsAuthenticated, PlatformPortalEnabledPermission, PlatformAdminPermission]
    platform_minimum_role = PlatformAdminRole.VIEWER

    def initial(self, request, *args, **kwargs):
        auth = request.META.get("HTTP_AUTHORIZATION") or ""
        raw = auth.split(" ", 1)[1].strip() if auth.lower().startswith("bearer ") else ""
        if raw.startswith("pat_"):
            raise PermissionDenied(
                "Personal access tokens can't be used for platform admin APIs"
            )
        super().initial(request, *args, **kwargs)
        minimum = getattr(self, "platform_minimum_role", PlatformAdminRole.VIEWER)
        self.platform_admin = require_platform_role(request.user, minimum)
