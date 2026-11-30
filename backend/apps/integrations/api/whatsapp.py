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
        event__workspace_id=workspace.id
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


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def whatsapp_campaigns(request):
    workspace, error = _require_workspace_member(request)
    if error:
        return error

    from django.db.models import Count, Q

    # We expect exactly 4 fixed templates:
    # 1. registration_confirmation
    # 2. event_invitation
    # 3. pre_event_reminder
    # 4. post_event_thank_you

    # Cumulative, matching the campaign analytics endpoint. These were exclusive
    # — 'sent' counted only rows still sitting at 'sent' — so one message that
    # had been read reported sent=0, delivered=0, read=1 here and sent=1,
    # delivered=1, read=1 there. Same question, two answers, and the one on this
    # screen made a healthy campaign look like nothing had gone out.
    #
    # A message that was read was necessarily sent and delivered, so each stage
    # counts everything that reached at least that far.
    aggregations = WhatsAppMessageLog.objects.filter(
        event__workspace_id=workspace.id
    ).values('template_name').annotate(
        sent=Count('id', filter=Q(status__in=['sent', 'delivered', 'read'])),
        delivered=Count('id', filter=Q(status__in=['delivered', 'read'])),
        read=Count('id', filter=Q(status='read')),
        failed=Count('id', filter=Q(status='failed')),
        queued=Count('id', filter=Q(status='queued'))
    )

    # Format into a clean response matching the 4 expected types
    templates_meta = {
        'registration_confirmation': {'name': 'Registration Confirmation'},
        'event_invitation': {'name': 'Event Invitation & RSVP'},
        'pre_event_reminder': {'name': 'Pre-Event Reminder'},
        'post_event_thank_you': {'name': 'Post-Event Thank You'},
    }

    # Initialize all with 0 counts
    results = {}
    for key, meta in templates_meta.items():
        results[key] = {
            'template_id': key,
            'name': meta['name'],
            'sent': 0,
            'delivered': 0,
            'read': 0,
            'failed': 0,
            'queued': 0,
            'total': 0,
        }

    for agg in aggregations:
        t_name = agg['template_name']
        if t_name in results:
            results[t_name].update({
                'sent': agg['sent'],
                'delivered': agg['delivered'],
                'read': agg['read'],
                'failed': agg['failed'],
                'queued': agg['queued'],
                # Now that the stages overlap, summing them would count a read
                # message three times. 'sent' already covers everything that
                # left, so the row total is that plus what never did.
                'total': agg['sent'] + agg['failed'] + agg['queued'],
            })

    return Response({'results': list(results.values())})
