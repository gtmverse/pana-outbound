import ipaddress

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission

from apps.platform.models.agent import ServiceToken
from apps.platform.services.service_tokens import ServicePrincipal, ip_allowed, lookup_service_token


def client_ip(request) -> str:
    """Client address from the trusted proxy's X-Forwarded-For entry.

    With TRUSTED_PROXY_COUNT=n the client is parts[-n]. A shorter or invalid
    list falls back to REMOTE_ADDR so a spoofed left-hand entry is ignored.
    """
    remote = (request.META.get("REMOTE_ADDR") or "").strip()
    count = int(getattr(settings, "TRUSTED_PROXY_COUNT", 1) or 0)
    forwarded = (request.META.get("HTTP_X_FORWARDED_FOR") or "").strip()
    parts = [part.strip() for part in forwarded.split(",") if part.strip()]
    if count <= 0 or len(parts) < count:
        return remote
    candidate = parts[-count]
    try:
        ipaddress.ip_address(candidate)
    except ValueError:
        return remote
    return candidate


class ServiceTokenAuthentication(BaseAuthentication):
    """Accept Authorization: Bearer svc_… and attach a service principal."""

    keyword = "Bearer"

    def authenticate_header(self, request):
        return self.keyword

    def authenticate(self, request):
        header = request.headers.get("Authorization") or ""
        if not header.startswith(f"{self.keyword} "):
            return None
        raw = header[len(self.keyword) + 1 :].strip()
        if not raw.startswith("svc_"):
            return None
        token = lookup_service_token(raw)
        if token is None:
            raise AuthenticationFailed("Invalid or revoked service token.")
        allowed = [ip for ip in (token.allowed_ips or []) if ip]
        if allowed and not ip_allowed(client_ip(request), allowed):
            raise AuthenticationFailed("Service token is not allowed from this IP.")
        ServiceToken.objects.filter(pk=token.pk).update(last_used_at=timezone.now())
        return ServicePrincipal(token), token


class ServiceScopePermission(BasePermission):
    """Allow only a service principal that holds the view's required scope."""

    def has_permission(self, request, view):
        principal = getattr(request, "user", None)
        token = getattr(request, "auth", None)
        if not getattr(principal, "is_service", False) or not isinstance(token, ServiceToken):
            return False
        required = getattr(view, "required_scope", "")
        if required and required not in (token.scopes or []):
            return False
        return True
