"""Parse Knowlarity call events and create leads."""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING, Optional

from django.db import transaction
from django.utils import timezone

if TYPE_CHECKING:
    from apps.integrations.services.credential_resolver import KnowlarityConnectionAdapter

logger = logging.getLogger(__name__)


def normalize_phone(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = re.sub(r'[^\d+]', '', str(value).strip())
    if not cleaned or cleaned in ('null', 'None'):
        return None
    if not cleaned.startswith('+'):
        if len(cleaned) == 10:
            cleaned = f'+91{cleaned}'
        elif len(cleaned) == 12 and cleaned.startswith('91'):
            cleaned = f'+{cleaned}'
    return cleaned


def is_call_end_event(payload: dict) -> bool:
    event = str(payload.get('event') or payload.get('event_type') or '').upper()
    if event == 'HANGUP':
        return True
    return str(payload.get('type') or '').upper() == 'CDR'


def extract_call_uuid(payload: dict) -> str | None:
    for key in ('uuid', 'unique_id', 'call_uuid'):
        val = payload.get(key)
        if val:
            return str(val)
    events = payload.get('events')
    if isinstance(events, dict):
        val = events.get('unique_id')
        if val:
            return str(val)
    return None


def extract_phone_number(payload: dict) -> str | None:
    phone = normalize_phone(payload.get('customer_number'))
    if phone:
        return phone

    call_type = payload.get('Call_Type') or payload.get('call_type') or payload.get('call_direction')
    if call_type is not None:
        direction = str(call_type).lower()
        if 'incoming' in direction or direction in ('0', 'false'):
            phone = normalize_phone(payload.get('caller_id'))
            if phone:
                return phone
        if 'outgoing' in direction or direction in ('1', 'true'):
            phone = normalize_phone(payload.get('destination') or payload.get('called'))
            if phone:
                return phone

    events = payload.get('events')
    if isinstance(events, dict):
        direction = str(events.get('direction', '')).lower()
        if 'incoming' in direction or events.get('INCOMING_SYS') is True:
            phone = normalize_phone(events.get('CALLERID_SYS') or events.get('caller'))
        else:
            phone = normalize_phone(events.get('called') or events.get('app_params0'))
        if phone:
            return phone

    for key in ('caller_id', 'called', 'caller', 'CALLERID_SYS'):
        phone = normalize_phone(payload.get(key))
        if phone:
            return phone

    return None


def extract_call_status(payload: dict) -> str:
    parts: list[str] = []

    for key in (
        'business_call_type',
        'New_Hangup_Cause',
        'call_status',
        'destination',
        'customer_status',
        'agent_status',
    ):
        val = payload.get(key)
        if val not in (None, '', 'null', 'None'):
            parts.append(str(val))

    events = payload.get('events')
    if isinstance(events, dict):
        for key in ('New_Hangup_Cause', 'business_call_type', 'answered'):
            val = events.get(key)
            if val not in (None, '', 'null', 'None'):
                parts.append(str(val))

    call_type = payload.get('Call_Type') or payload.get('call_direction')
    if call_type not in (None, '', 'null', 'None'):
        parts.insert(0, str(call_type))

    deduped: list[str] = []
    seen = set()
    for part in parts:
        if part not in seen:
            deduped.append(part)
            seen.add(part)
    return ' - '.join(deduped) if deduped else 'Unknown'


def ensure_call_status_custom_field(workspace):
    from apps.custom_fields.models import CustomField

    field, _ = CustomField.objects.get_or_create(
        workspace=workspace,
        category='lead',
        name='call_status',
        defaults={
            'label': 'Call Status',
            'type': 'short_text',
            'order': 999,
        },
    )
    return field


def ensure_knowlarity_capture_form(workspace, user):
    """Create or return a leads form with default phone field for Knowlarity."""
    from apps.forms.models import Form, FormModule, FormStatus

    existing = Form.objects.filter(
        workspace=workspace,
        name='Knowlarity Calls',
        module=FormModule.LEADS,
    ).first()
    if existing:
        return existing

    phone_field_id = 'knowlarity_phone'
    return Form.objects.create(
        workspace=workspace,
        name='Knowlarity Calls',
        description='Auto-created for Knowlarity inbound/outbound call leads.',
        module=FormModule.LEADS,
        status=FormStatus.PUBLISHED,
        fields=[
            {
                'id': phone_field_id,
                'type': 'phone',
                'label': 'Phone Number',
                'required': True,
                'placeholder': '',
                'help_text': '',
                'options': [],
            },
        ],
        lead_mapping={phone_field_id: 'phone'},
        settings={
            'auto_convert_to_lead': False,
            'submit_text': 'Submit',
            'success_message': 'Thank you!',
        },
        created_by=user,
    )


def get_phone_field_id(form) -> Optional[str]:
    for field in form.fields or []:
        if isinstance(field, dict) and field.get('type') == 'phone':
            return field.get('id')
    for field_id, lead_field in (form.lead_mapping or {}).items():
        if lead_field == 'phone':
            return field_id
    return None


def _resolve_event(integration: 'KnowlarityConnectionAdapter'):
    return integration.default_event


def _lead_exists_for_call(call_uuid: str | None, workspace_id) -> bool:
    if not call_uuid:
        return False
    from apps.leads.models.lead import Lead

    return Lead.objects.filter(
        source='knowlarity',
        raw_payload__knowlarity_call_uuid=call_uuid,
        raw_payload__workspace_id=str(workspace_id),
    ).exists()


@transaction.atomic
def create_lead_from_call_end(integration: 'KnowlarityConnectionAdapter', payload: dict):
    """
    Create a lead when a Knowlarity call ends (HANGUP or CDR event).
    Returns the Lead instance or None if skipped.
    """
    from apps.forms.models import FormSubmission
    from apps.leads.models.lead import Lead
    from apps.leads.services.lead_status_service import get_default_status_slug
    from apps.leads.services.person_merge import get_or_create_person_by_phone

    if not is_call_end_event(payload):
        logger.info('Knowlarity payload ignored: not a call-end event')
        return None

    phone = extract_phone_number(payload)
    if not phone:
        logger.warning('Knowlarity call-end event missing phone number: %s', payload)
        return None

    call_uuid = extract_call_uuid(payload)
    workspace = integration.workspace

    if _lead_exists_for_call(call_uuid, workspace.id):
        logger.info('Knowlarity lead already exists for call uuid=%s', call_uuid)
        return None

    call_status = extract_call_status(payload)
    custom_field_slug = integration.call_status_custom_field or 'call_status'
    ensure_call_status_custom_field(workspace)

    event = _resolve_event(integration)
    status_slug = get_default_status_slug(workspace.id)

    person, _ = get_or_create_person_by_phone(
        phone,
        defaults={
            'full_name': phone,
            'first_seen_event': event,
            'last_seen_event': event,
        },
    )

    custom_fields_data = {custom_field_slug: call_status}

    form = integration.form
    submission = None
    if form:
        phone_field_id = get_phone_field_id(form)
        submission_data = {}
        if phone_field_id:
            submission_data[phone_field_id] = phone
        if submission_data:
            submission = FormSubmission.objects.create(
                form=form,
                event=event,
                data=submission_data,
                attribution={'source': 'knowlarity', 'call_uuid': call_uuid},
            )

    lead = Lead.objects.create(
        person=person,
        event=event,
        source='knowlarity',
        status=status_slug,
        first_name=phone,
        last_name='',
        display_name=phone,
        phone=phone,
        custom_fields_data=custom_fields_data,
        raw_payload={
            'workspace_id': str(workspace.id),
            'knowlarity_call_uuid': call_uuid,
            'knowlarity_payload': payload,
            'form_submission_id': str(submission.id) if submission else None,
        },
        event_name=event.name if event else '',
        event_date=event.start_date if event else None,
    )

    if submission:
        submission.converted_to_lead = True
        submission.lead = lead
        submission.save(update_fields=['converted_to_lead', 'lead'])

    integration.last_event_at = timezone.now()
    integration.save(update_fields=['last_event_at', 'updated_at'])

    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=workspace.id,
            event_type='lead.created',
            payload={
                'lead_id': str(lead.id),
                'display_name': lead.display_name or lead.phone,
                'source': 'knowlarity',
                'target_url': (
                    f'/events/{workspace.id}/leads/{lead.slug or lead.id}'
                ),
            },
        )
    except Exception:
        logger.exception('Failed to emit lead.created for Knowlarity lead %s', lead.id)

    logger.info(
        'Created Knowlarity lead %s phone=%s status=%s',
        lead.id,
        phone,
        call_status,
    )
    return lead


def register_knowlarity_notifications(integration: 'KnowlarityConnectionAdapter') -> tuple[bool, str]:
    """Register SR number with Knowlarity Notifications API."""
    import requests

    sr_key = integration.sr_api_key
    x_key = integration.x_api_key
    if not sr_key or not x_key:
        return False, 'SR API key and x-api-key are required'

    url = f'https://kpi.knowlarity.com/{integration.channel}/v1/account/notifications'
    headers = {
        'channel': integration.channel,
        'x-api-key': x_key,
        'authorization': sr_key,
        'content-type': 'application/json',
        'cache-control': 'no-cache',
    }
    body = {'knowlarity_number': [integration.knowlarity_number]}

    try:
        response = requests.post(url, json=body, headers=headers, timeout=30)
        if response.status_code == 200:
            integration.notifications_registered = True
            integration.save(update_fields=['notifications_registered', 'updated_at'])
            return True, response.text
        return False, f'HTTP {response.status_code}: {response.text[:500]}'
    except requests.RequestException as exc:
        return False, str(exc)
