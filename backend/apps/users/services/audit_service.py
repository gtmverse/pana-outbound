from apps.users.models import AuthAudit
from common.utils import get_client_ip, get_user_agent

def log_auth_event(user, event_type, request, meta=None):
    """Log authentication-related events."""
    AuthAudit.objects.create(
        user=user,
        event_type=event_type,
        ip_address=get_client_ip(request),
        user_agent=get_user_agent(request),
        meta=meta or {}
    )
