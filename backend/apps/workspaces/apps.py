from django.apps import AppConfig


def _connect_public_host_cors():
    try:
        from corsheaders.signals import check_request_enabled
    except ImportError:
        return

    from urllib.parse import urlparse

    from apps.workspaces.services.public_host import resolve_workspace_by_hostname

    def allow_verified_public_host(sender, request, **kwargs):
        origin = request.headers.get("Origin")
        if not origin:
            return None
        try:
            hostname = urlparse(origin).hostname or ""
            if resolve_workspace_by_hostname(hostname):
                return True
        except ValueError:
            return None
        return None

    def allow_public_api_origin(sender, request, **kwargs):
        # Share pages can be opened from any app host. These routes are
        # unauthenticated, so reflect the caller origin for /api/public/.
        path = getattr(request, "path", "") or ""
        if path.startswith("/api/public/"):
            return True
        return None

    check_request_enabled.connect(allow_verified_public_host)
    check_request_enabled.connect(allow_public_api_origin)


class WorkspacesConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.workspaces"

    def ready(self):
        import apps.workspaces.signals  # noqa: F401

        _connect_public_host_cors()
