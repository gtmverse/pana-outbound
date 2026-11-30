"""Generate CSV export for workspace leads (Contacts)."""

from __future__ import annotations

import csv

from common.csv_safety import SafeCsvWriter
import io
from collections import defaultdict
from datetime import date, datetime
from typing import Iterable

from django.http import HttpResponse
from django.utils import timezone

from apps.leads.lifecycle_choices import (
    PANA_LIFECYCLE_CONTACT,
    PANA_LIFECYCLE_STAGE_CHOICES,
)
from apps.leads.models.lead import Lead
from apps.leads.models.lead_status import LeadStatus
from apps.leads.services.csv_field_mapper import get_workspace_lead_custom_fields

EXPORT_MAX_ROWS = 10_000

STANDARD_COLUMNS = [
    ('email', 'Email'),
    ('phone', 'Phone'),
    ('first_name', 'First Name'),
    ('last_name', 'Last Name'),
    ('display_name', 'Display Name'),
    ('company', 'Company'),
    ('job_title', 'Job Title'),
]

META_COLUMNS = [
    ('status', 'Status'),
    ('source', 'Source'),
    ('lead_score', 'Lead Score'),
    ('event_name', 'Event'),
    ('captured_at', 'Captured At'),
]

# Table columns that were previously omitted from CSV export.
TABLE_EXTRA_COLUMNS = [
    ('notes', 'Notes'),
    ('tags', 'Tags'),
    ('activations_attended', 'Activities'),
    ('pana_lifecycle_stage', 'Lifecycle'),
    ('event_interest_level', 'Lead Type'),
    ('next_follow_up_date', 'Next Follow Up'),
    ('assigned_to', 'Assigned to'),
    ('captured_by', 'Created by'),
    ('created_at', 'Created'),
    ('updated_at', 'Last updated'),
]

LOCATION_COLUMNS = [
    ('ip_country', 'IP Country'),
    ('ip_state', 'IP State'),
    ('ip_city', 'IP City'),
    ('capture_ip', 'Capture IP'),
    ('country', 'Country'),
    ('state', 'State'),
    ('city', 'City'),
]

ATTRIBUTION_KEYS = [
    ('utm_source', 'UTM Source'),
    ('utm_medium', 'UTM Medium'),
    ('utm_campaign', 'UTM Campaign'),
    ('utm_content', 'UTM Content'),
    ('utm_term', 'UTM Term'),
    ('utm_id', 'UTM ID'),
    ('utm_creative_format', 'Creative Format'),
    ('utm_marketing_tactic', 'Marketing Tactic'),
    ('referrer', 'Referrer'),
]

SOURCE_LABELS = {
    'qr': 'QR Scan',
    'ocr': 'Badge',
    'manual': 'Manual Entry',
    'crm': 'CRM Sync',
    'demo_booking': 'Demo Booking',
    'calendly': 'Calendly',
    'google_meet': 'Google Meet',
    'csv': 'CSV Import',
    'business_card': 'Business Card',
    'form': 'Form',
    'hubspot': 'HubSpot',
    'pipedrive': 'Pipedrive',
    'salesforce': 'Salesforce',
    'zoho-crm': 'Zoho CRM',
    'pre_event_signal': 'Pre-Event Signal',
    'nearby_icp': 'Nearby ICP',
}

LIFECYCLE_LABELS = dict(PANA_LIFECYCLE_STAGE_CHOICES)

INTEREST_LEVEL_LABELS = {
    'hot': 'Hot',
    'warm': 'Warm',
    'cold': 'Cold',
}


def _lead_source_label(lead: Lead) -> str:
    channel = (lead.event_channel or '').strip().lower()
    if lead.source == 'crm' and channel == 'zoho-crm':
        return 'Zoho CRM'
    if lead.source == 'crm' and channel in SOURCE_LABELS:
        return SOURCE_LABELS[channel]
    raw = lead.raw_payload if isinstance(lead.raw_payload, dict) else {}
    if lead.source == 'crm' and raw.get('zoho_sync'):
        return 'Zoho CRM'
    if lead.source == 'crm' and raw.get('hubspot_sync'):
        return 'HubSpot'
    return SOURCE_LABELS.get(lead.source or '', lead.source or '')


def _format_custom_field_csv_value(field, raw) -> str:
    if raw is None or raw == '':
        return ''
    if field.type == 'checkbox':
        return 'Yes' if raw else 'No'
    if field.type == 'multi_select':
        if isinstance(raw, list):
            return '; '.join(str(item).strip() for item in raw if str(item).strip())
        return str(raw)
    if field.type == 'date':
        text = str(raw)
        try:
            parsed = datetime.fromisoformat(text.replace('Z', '+00:00'))
            return parsed.date().isoformat()
        except ValueError:
            return text
    if field.type == 'number':
        try:
            num = float(raw)
            if num.is_integer():
                return str(int(num))
            return str(num)
        except (TypeError, ValueError):
            return str(raw)
    return str(raw)


def _status_label_map(workspace_id) -> dict[str, str]:
    rows = LeadStatus.objects.filter(workspace_id=workspace_id, is_active=True).only(
        'slug', 'name'
    )
    return {row.slug: row.name for row in rows}


def _lead_event_name(lead: Lead) -> str:
    if lead.event_name:
        return lead.event_name
    event = getattr(lead, 'event', None)
    if event and getattr(event, 'name', None):
        return event.name
    return ''


def _lead_attribution(lead: Lead) -> dict:
    payload = lead.raw_payload or {}
    attribution = payload.get('attribution')
    return attribution if isinstance(attribution, dict) else {}


def _format_datetime(value) -> str:
    if not value:
        return ''
    if timezone.is_aware(value):
        value = timezone.localtime(value)
    return value.strftime('%Y-%m-%d %H:%M')


def _user_label(user) -> str:
    if user is None:
        return ''
    return (getattr(user, 'name', None) or getattr(user, 'email', None) or '').strip()


def _lifecycle_label(stage: str | None) -> str:
    key = (stage or PANA_LIFECYCLE_CONTACT).strip().lower() or PANA_LIFECYCLE_CONTACT
    return LIFECYCLE_LABELS.get(key, key.replace('_', ' ').title())


def _interest_level_label(level: str | None) -> str:
    key = (level or '').strip().lower()
    if not key:
        return ''
    return INTEREST_LEVEL_LABELS.get(key, key.replace('_', ' ').title())


def _notes_text(lead: Lead, notes_by_lead: dict) -> str:
    bodies = notes_by_lead.get(lead.id) or []
    if bodies:
        return ' | '.join(bodies)
    return (lead.notes or '').strip()


def _tags_text(lead: Lead) -> str:
    raw = lead.tags or []
    if not isinstance(raw, list):
        return str(raw or '')
    titles: list[str] = []
    for tag in raw:
        if isinstance(tag, dict):
            title = str(tag.get('title') or tag.get('name') or '').strip()
            if title:
                titles.append(title)
        elif tag:
            titles.append(str(tag).strip())
    return '; '.join(title for title in titles if title)


def _activities_text(lead: Lead, activations_by_lead: dict) -> str:
    rows = activations_by_lead.get(str(lead.id)) or []
    names = [str(row.get('name') or '').strip() for row in rows]
    return '; '.join(name for name in names if name)


def _load_export_lookups(leads: list[Lead], *, workspace_id) -> dict:
    from apps.events.services.activation_attendance import (
        build_activations_attended_by_lead,
    )
    from apps.leads.models.note import LeadNote
    from apps.leads.models.workspace_contact import WorkspaceContact

    lead_ids = [lead.id for lead in leads]
    person_ids = [lead.person_id for lead in leads if lead.person_id]

    notes_by_lead: dict = defaultdict(list)
    if lead_ids:
        for note in (
            LeadNote.objects.filter(lead_id__in=lead_ids)
            .order_by('created_at')
            .only('lead_id', 'body')
            .iterator(chunk_size=1000)
        ):
            text = (note.body or '').strip()
            if text:
                notes_by_lead[note.lead_id].append(text)

    lifecycle_by_person = {}
    if workspace_id and person_ids:
        lifecycle_by_person = dict(
            WorkspaceContact.objects.filter(
                workspace_id=workspace_id,
                person_id__in=person_ids,
            ).values_list('person_id', 'pana_lifecycle_stage')
        )

    return {
        'notes_by_lead': notes_by_lead,
        'activations_by_lead': build_activations_attended_by_lead(lead_ids),
        'lifecycle_by_person': lifecycle_by_person,
    }


def build_leads_csv_rows(
    leads: Iterable[Lead],
    *,
    workspace_id,
    custom_fields,
    status_labels: dict[str, str],
    lookups: dict | None = None,
) -> tuple[list[str], list[list[str]]]:
    leads = list(leads)
    lookups = lookups or _load_export_lookups(leads, workspace_id=workspace_id)
    notes_by_lead = lookups.get('notes_by_lead') or {}
    activations_by_lead = lookups.get('activations_by_lead') or {}
    lifecycle_by_person = lookups.get('lifecycle_by_person') or {}

    headers = [label for _, label in STANDARD_COLUMNS]
    headers.extend(label for _, label in META_COLUMNS)
    headers.extend(label for _, label in TABLE_EXTRA_COLUMNS)
    headers.extend(label for _, label in LOCATION_COLUMNS)
    headers.extend(label for _, label in ATTRIBUTION_KEYS)
    headers.extend(field.label for field in custom_fields)

    rows: list[list[str]] = []
    for lead in leads:
        row: list[str] = []
        for attr, _label in STANDARD_COLUMNS:
            val = getattr(lead, attr, '') or ''
            row.append(str(val))

        for attr, _label in META_COLUMNS:
            if attr == 'status':
                slug = lead.status or ''
                row.append(status_labels.get(slug, slug.replace('_', ' ').title()))
            elif attr == 'source':
                row.append(_lead_source_label(lead))
            elif attr == 'lead_score':
                row.append(str(lead.lead_score if lead.lead_score is not None else ''))
            elif attr == 'event_name':
                row.append(_lead_event_name(lead))
            elif attr == 'captured_at':
                row.append(_format_datetime(lead.captured_at))
            else:
                row.append(str(getattr(lead, attr, '') or ''))

        for attr, _label in TABLE_EXTRA_COLUMNS:
            if attr == 'notes':
                row.append(_notes_text(lead, notes_by_lead))
            elif attr == 'tags':
                row.append(_tags_text(lead))
            elif attr == 'activations_attended':
                row.append(_activities_text(lead, activations_by_lead))
            elif attr == 'pana_lifecycle_stage':
                stage = lifecycle_by_person.get(lead.person_id)
                row.append(_lifecycle_label(stage))
            elif attr == 'event_interest_level':
                row.append(_interest_level_label(lead.event_interest_level))
            elif attr == 'next_follow_up_date':
                row.append(_format_datetime(getattr(lead, 'next_follow_up_date', None)))
            elif attr == 'assigned_to':
                row.append(_user_label(getattr(lead, 'assigned_to', None)))
            elif attr == 'captured_by':
                row.append(_user_label(getattr(lead, 'captured_by', None)))
            elif attr in ('created_at', 'updated_at'):
                row.append(_format_datetime(getattr(lead, attr, None)))
            else:
                row.append(str(getattr(lead, attr, '') or ''))

        for attr, _label in LOCATION_COLUMNS:
            row.append(str(getattr(lead, attr, '') or ''))

        attribution = _lead_attribution(lead)
        for key, _label in ATTRIBUTION_KEYS:
            row.append(str(attribution.get(key) or ''))

        custom_data = lead.custom_fields_data or {}
        for field in custom_fields:
            row.append(_format_custom_field_csv_value(field, custom_data.get(field.name)))

        rows.append(row)

    return headers, rows


def build_leads_csv_response(queryset, *, workspace_id) -> HttpResponse:
    total = queryset.count()
    if total > EXPORT_MAX_ROWS:
        raise ValueError(
            f'Export limited to {EXPORT_MAX_ROWS:,} leads. '
            f'Your selection matches {total:,}. Narrow filters and try again.'
        )

    custom_fields = get_workspace_lead_custom_fields(workspace_id)
    status_labels = _status_label_map(workspace_id)

    leads = list(
        queryset.select_related('event', 'assigned_to', 'captured_by')
    )
    lookups = _load_export_lookups(leads, workspace_id=workspace_id)
    headers, rows = build_leads_csv_rows(
        leads,
        workspace_id=workspace_id,
        custom_fields=custom_fields,
        status_labels=status_labels,
        lookups=lookups,
    )

    buffer = io.StringIO()
    # Wrapped so a value beginning with = + - @ is written as text.
    # Those come from public form submissions and would otherwise run
    # as a formula when somebody opens the file (CSV injection).
    writer = SafeCsvWriter(csv.writer(buffer))
    writer.writerow(headers)
    writer.writerows(rows)

    today = date.today().isoformat()
    filename = f'leads-{today}.csv'
    response = HttpResponse(
        '\ufeff' + buffer.getvalue(),
        content_type='text/csv; charset=utf-8',
    )
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response
