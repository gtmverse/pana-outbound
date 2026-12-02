from django.conf import settings
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.whatsapp.models.message_log import WhatsAppMessageLog


def _require_workspace_member(request):
    """Resolve the workspace from the request header and check membership.

    Returns (workspace, None) on success or (None, Response) on failure.
    """
    workspace_id = request.META.get('HTTP_X_WORKSPACE_ID')
    if not workspace_id:
        return None, Response({'error': 'Workspace context required'}, status=400)

    from apps.workspaces.models import Workspace, WorkspaceMembership

    if not WorkspaceMembership.objects.filter(
        workspace_id=workspace_id, user=request.user, is_active=True
    ).exists():
        return None, Response({'error': 'Not a member of this workspace'}, status=403)

    workspace = Workspace.objects.filter(id=workspace_id).first()
    if workspace is None:
        return None, Response({'error': 'Workspace not found'}, status=404)

    return workspace, None


def _mask_sender_number():
    """Mask the configured sender so the UI can show it without exposing it.

    Returns None when no display number is configured — the caller must not
    invent one, otherwise the panel reports a sender that cannot send.
    """
    number = (getattr(settings, 'META_WHATSAPP_DISPLAY_NUMBER', '') or '').strip()
    if not number:
        return None

    digits = [c for c in number if c.isdigit()]
    if len(digits) <= 5:
        return number

    visible = ''.join(digits[:-5])
    return f"+{visible} {'X' * 5}"


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def whatsapp_status(request):
    workspace, error = _require_workspace_member(request)
    if error:
        return error

    credentials_configured = bool(
        (getattr(settings, 'META_WHATSAPP_ACCESS_TOKEN', '') or '').strip()
        and (getattr(settings, 'META_WHATSAPP_PHONE_NUMBER_ID', '') or '').strip()
    )

    if not credentials_configured:
        status_value = 'not_configured'
    elif workspace.is_whatsapp_enabled is False:
        status_value = 'disabled'
    else:
        status_value = 'active'

    last_log = WhatsAppMessageLog.objects.filter(
        campaign__workspace_id=workspace.id
    ).order_by('-created_at').first()

    # The sender is one platform-wide Meta number shared by every workspace —
    # META_WHATSAPP_* are process settings, not per-workspace credentials. The
    # panel showed the masked number beside a green "Active" tick and said
    # nothing else, so an organiser reasonably read it as their own WhatsApp
    # Business number and told their attendees to expect it.
    #
    # Reported from here rather than hardcoded in the UI so that when
    # per-workspace credentials land this flips on its own, per workspace,
    # instead of needing the frontend copy changed to match.
    return Response({
        'status': status_value,
        'credentials_configured': credentials_configured,
        'masked_number': _mask_sender_number(),
        'is_shared_number': credentials_configured,
        'last_message_at': last_log.created_at.isoformat() if last_log else None
    })

