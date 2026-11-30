"""Read model: customer-facing one-shot emails as Outreach automations."""

from __future__ import annotations

from typing import Any

from apps.email_campaigns.models import EmailSequence, SequenceStatus, SequenceTriggerType
from apps.emails.models import EmailTrigger
from apps.events.models import Event
from apps.forms.models import Form
from apps.users.models import BusinessCard, BusinessCardTemplate

# Triggers that are customer-facing one-shots / template automations (excl. internal).
CUSTOMER_TEMPLATE_TRIGGERS = frozenset(
    {
        'event_registration',
        'event_reminder_24h',
        'event_reminder_1h',
        'event_followup',
        'lead_created',
        'lead_status_change',
        'lead_assigned',
    }
)

# Map sequence / automation trigger keys used for overlap checks.
NURTURE_OVERLAP_TRIGGERS = frozenset(
    {
        'lead_created',
        'lead_status_change',
        'lead_assigned',
        'event_followup',
        'event_registration',
    }
)


def _manage_path(kind: str, ref_id: str) -> str:
    """Frontend-relative path under the workspace (caller prefixes workspace)."""
    paths = {
        'event_lead_external': f'/events/{ref_id}/edit?section=follow-up',
        'event_lead_internal': f'/events/{ref_id}/edit?section=follow-up',
        'form_auto_reply': f'/settings/forms/{ref_id}?tab=email',
        'connection_follow_up_template': f'/business-cards?template={ref_id}',
        'connection_follow_up_card': f'/business-cards/{ref_id}/edit?section=lead_followup',
        'template_trigger': '/settings/email-templates',
    }
    return paths.get(kind, '/email-campaigns?tab=transactional')


def list_outreach_automations(workspace_id) -> list[dict[str, Any]]:
    """
    Aggregate existing one-shot configs into a stable list for the Outreach hub.

    Each item is email-only for now; ``channel`` is always ``email``.
    """
    items: list[dict[str, Any]] = []

    # --- Event lead follow-up (external / internal) ---
    for event in Event.objects.filter(workspace_id=workspace_id).only(
        'id',
        'name',
        'external_lead_email_enabled',
        'internal_lead_email_enabled',
        'external_lead_template_id',
        'internal_lead_template_id',
        'updated_at',
    ):
        items.append(
            {
                'id': f'event-lead-external:{event.id}',
                'kind': 'event_lead_external',
                'name': f'Lead follow-up — {event.name}',
                'description': 'Email sent to the lead when captured at this event',
                'trigger': 'lead_created',
                'channel': 'email',
                'status': 'active' if event.external_lead_email_enabled else 'paused',
                'scope_type': 'event',
                'scope_id': str(event.id),
                'scope_label': event.name,
                'manage_path': _manage_path('event_lead_external', str(event.id)),
                'can_pause': True,
                'updated_at': event.updated_at.isoformat() if event.updated_at else None,
            }
        )
        items.append(
            {
                'id': f'event-lead-internal:{event.id}',
                'kind': 'event_lead_internal',
                'name': f'Internal lead notify — {event.name}',
                'description': 'Internal team notification when a lead is captured',
                'trigger': 'lead_created_internal',
                'channel': 'email',
                'status': 'active' if event.internal_lead_email_enabled else 'paused',
                'scope_type': 'event',
                'scope_id': str(event.id),
                'scope_label': event.name,
                'manage_path': _manage_path('event_lead_internal', str(event.id)),
                'can_pause': True,
                'updated_at': event.updated_at.isoformat() if event.updated_at else None,
            }
        )

    # --- Form auto-reply ---
    for form in Form.objects.filter(workspace_id=workspace_id).only(
        'id', 'name', 'email_settings', 'updated_at'
    ):
        es = form.email_settings or {}
        enabled = bool(es.get('send_auto_reply'))
        items.append(
            {
                'id': f'form-auto-reply:{form.id}',
                'kind': 'form_auto_reply',
                'name': f'Form thank-you — {form.name}',
                'description': 'Auto-reply to the respondent after form submission',
                'trigger': 'form_auto_reply',
                'channel': 'email',
                'status': 'active' if enabled else 'paused',
                'scope_type': 'form',
                'scope_id': str(form.id),
                'scope_label': form.name,
                'manage_path': _manage_path('form_auto_reply', str(form.id)),
                'can_pause': True,
                'updated_at': form.updated_at.isoformat() if getattr(form, 'updated_at', None) else None,
            }
        )

    # --- Connection follow-up (templates + cards that enable it) ---
    for tmpl in BusinessCardTemplate.objects.filter(workspace_id=workspace_id).only(
        'id', 'name', 'lead_capture_config', 'updated_at'
    ):
        cfg = tmpl.lead_capture_config or {}
        if not cfg.get('connection_follow_up_enabled') and not cfg:
            # Still list templates so users can discover the setting; mark paused.
            pass
        enabled = bool(cfg.get('connection_follow_up_enabled'))
        items.append(
            {
                'id': f'connection-follow-up-template:{tmpl.id}',
                'kind': 'connection_follow_up_template',
                'name': f'Connection follow-up — template {tmpl.name}',
                'description': 'Follow-up after someone connects via a business card',
                'trigger': 'connection_follow_up',
                'channel': 'email',
                'status': 'active' if enabled else 'paused',
                'scope_type': 'business_card_template',
                'scope_id': str(tmpl.id),
                'scope_label': tmpl.name,
                'manage_path': _manage_path('connection_follow_up_template', str(tmpl.id)),
                'can_pause': True,
                'updated_at': tmpl.updated_at.isoformat() if getattr(tmpl, 'updated_at', None) else None,
            }
        )

    for card in BusinessCard.objects.filter(workspace_id=workspace_id).only(
        'id', 'full_name', 'lead_capture_config', 'updated_at'
    ):
        cfg = card.lead_capture_config or {}
        if 'connection_follow_up_enabled' not in cfg:
            continue  # inherits template; avoid duplicate noise unless overridden
        enabled = bool(cfg.get('connection_follow_up_enabled'))
        label = (card.full_name or '').strip() or str(card.id)
        items.append(
            {
                'id': f'connection-follow-up-card:{card.id}',
                'kind': 'connection_follow_up_card',
                'name': f'Connection follow-up — {label}',
                'description': 'Card-level override for connection follow-up email',
                'trigger': 'connection_follow_up',
                'channel': 'email',
                'status': 'active' if enabled else 'paused',
                'scope_type': 'business_card',
                'scope_id': str(card.id),
                'scope_label': label,
                'manage_path': _manage_path('connection_follow_up_card', str(card.id)),
                'can_pause': True,
                'updated_at': card.updated_at.isoformat() if getattr(card, 'updated_at', None) else None,
            }
        )

    # --- Workspace email template triggers (customer-facing) ---
    triggers = (
        EmailTrigger.objects.filter(
            template__workspace_id=workspace_id,
            template__is_active=True,
            trigger_type__in=CUSTOMER_TEMPLATE_TRIGGERS,
        )
        .select_related('template')
        .order_by('trigger_type', 'template__name')
    )
    for tr in triggers:
        items.append(
            {
                'id': f'template-trigger:{tr.id}',
                'kind': 'template_trigger',
                'name': f'{tr.get_trigger_type_display()} — {tr.template.name}',
                'description': 'Workspace email template automation',
                'trigger': tr.trigger_type,
                'channel': 'email',
                'status': 'active' if tr.is_enabled else 'paused',
                'scope_type': 'workspace',
                'scope_id': str(workspace_id),
                'scope_label': 'Workspace',
                'manage_path': _manage_path('template_trigger', str(tr.template_id)),
                'can_pause': True,
                'template_id': str(tr.template_id),
                'trigger_id': str(tr.id),
                'updated_at': None,
            }
        )

    # Sort: active first, then name
    items.sort(key=lambda x: (0 if x['status'] == 'active' else 1, x['name'].lower()))
    return items


def set_automation_paused(workspace_id, automation_id: str, *, paused: bool) -> dict[str, Any]:
    """
    Pause/resume a catalog automation by id.
    Returns the updated automation dict or raises ValueError.
    """
    if ':' not in automation_id:
        raise ValueError('Invalid automation id')
    kind, raw_id = automation_id.split(':', 1)

    if kind == 'event-lead-external':
        event = Event.objects.filter(workspace_id=workspace_id, id=raw_id).first()
        if not event:
            raise ValueError('Event not found')
        event.external_lead_email_enabled = not paused
        event.save(update_fields=['external_lead_email_enabled', 'updated_at'])
    elif kind == 'event-lead-internal':
        event = Event.objects.filter(workspace_id=workspace_id, id=raw_id).first()
        if not event:
            raise ValueError('Event not found')
        event.internal_lead_email_enabled = not paused
        event.save(update_fields=['internal_lead_email_enabled', 'updated_at'])
    elif kind == 'form-auto-reply':
        form = Form.objects.filter(workspace_id=workspace_id, id=raw_id).first()
        if not form:
            raise ValueError('Form not found')
        es = dict(form.email_settings or {})
        es['send_auto_reply'] = not paused
        form.email_settings = es
        form.save(update_fields=['email_settings', 'updated_at'] if hasattr(form, 'updated_at') else ['email_settings'])
    elif kind == 'connection-follow-up-template':
        tmpl = BusinessCardTemplate.objects.filter(workspace_id=workspace_id, id=raw_id).first()
        if not tmpl:
            raise ValueError('Template not found')
        cfg = dict(tmpl.lead_capture_config or {})
        cfg['connection_follow_up_enabled'] = not paused
        tmpl.lead_capture_config = cfg
        tmpl.save(update_fields=['lead_capture_config', 'updated_at'] if hasattr(tmpl, 'updated_at') else ['lead_capture_config'])
    elif kind == 'connection-follow-up-card':
        card = BusinessCard.objects.filter(workspace_id=workspace_id, id=raw_id).first()
        if not card:
            raise ValueError('Business card not found')
        cfg = dict(card.lead_capture_config or {})
        cfg['connection_follow_up_enabled'] = not paused
        card.lead_capture_config = cfg
        card.save(update_fields=['lead_capture_config', 'updated_at'] if hasattr(card, 'updated_at') else ['lead_capture_config'])
    elif kind == 'template-trigger':
        tr = (
            EmailTrigger.objects.filter(
                id=raw_id,
                template__workspace_id=workspace_id,
            )
            .select_related('template')
            .first()
        )
        if not tr:
            raise ValueError('Trigger not found')
        tr.is_enabled = not paused
        tr.save(update_fields=['is_enabled'])
    else:
        raise ValueError(f'Unknown automation kind: {kind}')

    for item in list_outreach_automations(workspace_id):
        if item['id'] == automation_id:
            return item
    raise ValueError('Automation updated but not found in catalog')


def find_outreach_overlaps(
    workspace_id,
    *,
    trigger: str,
    scope_type: str | None = None,
    scope_id: str | None = None,
) -> list[dict[str, Any]]:
    """
    Return active automations and sequences that may fire for the same trigger/scope.

    Used to warn when creating a sequence or enabling a one-shot that would duplicate outreach.
    """
    trigger = (trigger or '').strip()
    overlaps: list[dict[str, Any]] = []

    if trigger in NURTURE_OVERLAP_TRIGGERS or trigger == 'lead_created':
        seq_trigger = trigger
        valid_seq_triggers = {c.value for c in SequenceTriggerType}
        if trigger == 'lead_created_internal':
            seq_qs = EmailSequence.objects.none()
        elif trigger not in valid_seq_triggers:
            seq_qs = EmailSequence.objects.none()
        else:
            seq_qs = EmailSequence.objects.filter(
                workspace_id=workspace_id,
                status=SequenceStatus.ACTIVE,
                trigger_type=seq_trigger,
            )

        for seq in seq_qs:
            conditions = seq.trigger_conditions or {}
            if scope_type == 'event' and scope_id:
                event_ids = conditions.get('event_ids') or conditions.get('events') or []
                if event_ids and str(scope_id) not in {str(x) for x in event_ids}:
                    # Sequence scoped to other events — not an overlap for this event
                    continue
            overlaps.append(
                {
                    'type': 'sequence',
                    'id': str(seq.id),
                    'name': seq.name,
                    'trigger': seq.trigger_type,
                    'status': seq.status,
                    'manage_path': f'/email-campaigns/sequences/{seq.id}',
                }
            )

    for item in list_outreach_automations(workspace_id):
        if item['status'] != 'active':
            continue
        if item['trigger'] != trigger:
            continue
        if scope_type == 'event' and scope_id:
            if item['scope_type'] == 'event' and item['scope_id'] != str(scope_id):
                continue
            if item['scope_type'] == 'workspace' and trigger in (
                'lead_created',
                'event_followup',
                'lead_status_change',
            ):
                # Workspace-level template can still fire for this event
                pass
            elif item['scope_type'] not in ('event', 'workspace'):
                continue
        overlaps.append(
            {
                'type': 'automation',
                'id': item['id'],
                'name': item['name'],
                'trigger': item['trigger'],
                'status': item['status'],
                'manage_path': item['manage_path'],
                'kind': item['kind'],
            }
        )

    return overlaps
