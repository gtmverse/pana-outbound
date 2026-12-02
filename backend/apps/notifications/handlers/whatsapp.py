"""Handlers for WhatsApp sending failures (category 'campaign')."""

from apps.notifications.services import bulk_create_notifications


def _recipients(workspace):
    """Admins and owners — the people who can actually fix this."""
    from apps.workspaces.models import WorkspaceMembership

    return [
        m.user for m in WorkspaceMembership.objects.filter(
            workspace=workspace,
            is_active=True,
            role__in=['admin', 'owner'],
            user__isnull=False,
        ).select_related('user')
    ]


def _campaign(payload):
    from apps.whatsapp.models.campaign import WhatsAppCampaign

    if not payload.get('campaign_id'):
        return None
    return WhatsAppCampaign.objects.filter(id=payload['campaign_id']).first()


def _target_url(workspace_id, campaign):
    if campaign is not None:
        return f'/w/{workspace_id}/whatsapp-campaigns/{campaign.id}'
    return f'/w/{workspace_id}/settings/integrations'


def handle_whatsapp_template_error(event_row):
    """whatsapp.template_error — a template Meta will not send any more.

    Every send using it fails identically until it is fixed or re-approved, so
    this is the difference between a campaign that stopped and a campaign
    nobody knew had stopped.
    """
    p = event_row.payload
    campaign = _campaign(p)
    workspace = event_row.workspace

    template = p.get('template_name') or 'a WhatsApp template'
    where = f' for {campaign.name}' if campaign is not None else ''

    bulk_create_notifications(
        workspace=workspace,
        recipients=_recipients(workspace),
        category='campaign',
        verb='whatsapp_template_error',
        title=f'WhatsApp messages are failing{where}',
        description=(
            f'Meta rejected the "{template}" template, so every message using it '
            f'is failing. Check the template status in WhatsApp Manager — it may '
            f'be paused, disabled, or its variables may no longer match. '
            f'Reported reason: {p.get("error_message") or "no reason given"}'
        ),
        target_type='whatsapp_campaign',
        target_id=campaign.id if campaign is not None else None,
        target_url=_target_url(workspace.id, campaign),
        # One per person per campaign per template, so a 10,000-person campaign
        # does not produce 10,000 notifications for one broken template.
        idempotency_key_template=(
            f'whatsapp.template_error:{p.get("campaign_id") or "none"}:'
            f'{template}:{{recipient_id}}'
        ),
        group_key=f'whatsapp.template_error:{p.get("campaign_id") or "none"}',
        source_event=event_row,
    )


def handle_whatsapp_config_error(event_row):
    """whatsapp.config_error — credentials, not content, are the problem.

    Nothing sends for anybody until this is fixed, so it goes to admins even
    when it surfaced inside one campaign.
    """
    p = event_row.payload
    workspace = event_row.workspace

    bulk_create_notifications(
        workspace=workspace,
        recipients=_recipients(workspace),
        category='campaign',
        verb='whatsapp_config_error',
        title='WhatsApp sending is not working',
        description=(
            'WhatsApp rejected our credentials, so no messages are going out. '
            'This usually means the access token has expired or the sending '
            'number is no longer registered. '
            f'Reported reason: {p.get("error_message") or "no reason given"}'
        ),
        target_type='whatsapp_config',
        target_id=None,
        target_url=f'/w/{workspace.id}/settings/integrations',
        # Not keyed on the campaign: the credentials are shared, so one alert
        # per workspace is the honest count however many campaigns noticed.
        idempotency_key_template=(
            f'whatsapp.config_error:{workspace.id}:{{recipient_id}}'
        ),
        group_key=f'whatsapp.config_error:{workspace.id}',
        source_event=event_row,
    )
