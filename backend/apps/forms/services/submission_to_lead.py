"""Convert a form submission into a Lead (manual or automatic)."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from django.contrib.auth import get_user_model
from django.db import DatabaseError

logger = logging.getLogger(__name__)

if TYPE_CHECKING:
    from apps.forms.models import Form, FormSubmission

User = get_user_model()

ALLOWED_LEAD_FIELDS = {
    'first_name', 'last_name', 'email', 'phone',
    'company', 'job_title', 'city', 'state', 'country', 'linkedin_url', 'notes',
    # A consent checkbox on the form. Stored inverted: ticked means "yes, message
    # me", which is whatsapp_opt_out = False.
    'whatsapp_opt_out',
    # The number the person gave as their WhatsApp number, when the form asks
    # for it separately from the general phone.
    'whatsapp_phone',
}

TYPE_AUTO_MAP = {'email': 'email', 'phone': 'phone', 'whatsapp': 'whatsapp_phone'}

LABEL_AUTO_MAP = [
    (['first name', 'firstname', 'given name'], 'first_name'),
    (['last name', 'lastname', 'surname', 'family name'], 'last_name'),
    (['full name', 'fullname', 'your name'], 'first_name'),
    (['company', 'organisation', 'organization', 'employer'], 'company'),
    (['job title', 'jobtitle', 'title', 'position', 'role'], 'job_title'),
    (['city', 'town'], 'city'),
    (['state', 'province', 'region'], 'state'),
    (['country'], 'country'),
    (['linkedin'], 'linkedin_url'),
    (['phone', 'mobile', 'contact number'], 'phone'),
    (['email'], 'email'),
    (['name'], 'first_name'),
]

NON_INPUT_FORM_TYPES = frozenset({'heading', 'divider', 'embed'})

#: Strings a checkbox might arrive as if it is ever submitted as text.
_CONSENT_TRUTHY = {'true', 'yes', 'on', '1', 'checked'}

#: Labels that mark a field as WhatsApp-specific. What it *maps to* depends on
#: the field type: a phone field is the number, a checkbox is the consent.
WHATSAPP_LABEL_KEYWORDS = ('whatsapp', 'whats app', 'wa number')


def _consent_given(raw) -> bool:
    """
    Did the person actually tick the WhatsApp consent box?

    An untouched checkbox is not sent at all by the renderer, so a missing value
    has to read as "no" — defaulting it to consent would message people who
    never agreed, which is exactly what Meta's opt-in policy forbids.
    """
    if raw is None:
        return False
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, str):
        return raw.strip().lower() in _CONSENT_TRUTHY
    if isinstance(raw, (list, tuple)):
        return bool(raw)
    return bool(raw)


def _format_submission_display_value(raw):
    """Human-readable string for notes and standard lead text fields."""
    if raw is None or raw == '':
        return None
    if isinstance(raw, bool):
        return 'Yes' if raw else 'No'
    if isinstance(raw, list):
        items = [str(item).strip() for item in raw if str(item).strip()]
        return ', '.join(items) if items else None
    if isinstance(raw, (int, float)):
        return str(raw)
    text = str(raw).strip()
    return text or None


def _coerce_submission_custom_value(field, raw):
    """Coerce a form submission value into a lead custom field value."""
    from apps.leads.services.csv_import import _coerce_custom_field_value

    if raw is None or raw == '':
        return None
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, (int, float)):
        return raw
    if isinstance(raw, list):
        if field.type == 'multi_select':
            return [str(item).strip() for item in raw if str(item).strip()]
        return ', '.join(str(item).strip() for item in raw if str(item).strip())
    return _coerce_custom_field_value(field, str(raw).strip())


def build_mapped_custom_fields(form: 'Form', submission: 'FormSubmission') -> dict:
    """Map submission values to workspace lead custom fields (custom:<name>)."""
    from apps.leads.services.csv_field_mapper import (
        _parse_custom_field_mapping,
        get_workspace_lead_custom_fields,
    )

    mapping = form.lead_mapping or {}
    field_defs_by_name = {
        f.name: f for f in get_workspace_lead_custom_fields(form.workspace_id)
    }
    data: dict = {}

    for field_id, target in mapping.items():
        custom_name = _parse_custom_field_mapping(target)
        if not custom_name or custom_name not in field_defs_by_name:
            continue
        if field_id not in (submission.data or {}):
            continue
        raw = submission.data.get(field_id)
        if raw is None or raw == '':
            continue
        coerced = _coerce_submission_custom_value(
            field_defs_by_name[custom_name],
            raw,
        )
        if coerced is not None:
            data[custom_name] = coerced

    return data


def _merge_notes_lines(mapped: dict, notes_lines: list[str]) -> None:
    if not notes_lines:
        return
    merged = '\n'.join(notes_lines)
    existing = (mapped.get('notes') or '').strip()
    mapped['notes'] = f'{existing}\n{merged}'.strip() if existing else merged


def build_mapped_fields(form: 'Form', submission: 'FormSubmission') -> dict:
    from apps.leads.services.csv_field_mapper import _parse_custom_field_mapping

    mapping = form.lead_mapping or {}
    mapped: dict = {}
    notes_lines: list[str] = []
    used_field_ids: set[str] = set()

    field_defs = {
        f['id']: f
        for f in (form.fields or [])
        if isinstance(f, dict) and f.get('id')
    }

    for field_id, lead_field in mapping.items():
        if _parse_custom_field_mapping(lead_field):
            if field_id in (submission.data or {}):
                used_field_ids.add(field_id)
            continue
        if lead_field not in ALLOWED_LEAD_FIELDS:
            continue
        if lead_field == 'whatsapp_opt_out':
            continue  # handled below — needs a boolean, and absence means "no"
        if field_id not in (submission.data or {}):
            continue
        val = submission.data.get(field_id)
        formatted = _format_submission_display_value(val)
        if formatted is None:
            continue
        used_field_ids.add(field_id)
        label = field_defs.get(field_id, {}).get('label') or field_id
        if lead_field == 'notes':
            notes_lines.append(f'{label}: {formatted}')
        else:
            mapped[lead_field] = formatted

    # A tickbox used to sit under every phone field — "this is my WhatsApp
    # number" — and ticking it was the opt-in. It is gone: giving a WhatsApp
    # number is now the only way to be reachable on WhatsApp, so a form that
    # does not ask for one produces nobody a campaign can message. That is the
    # point. A phone number is for phoning.
    #
    # Submissions saved while the tickbox existed still carry these keys, so
    # they are still swallowed here rather than spilling into the lead's notes
    # as "f_phone__whatsapp: True".
    for field_id in list(field_defs):
        used_field_ids.add(f'{field_id}__whatsapp')

    # A checkbox explicitly mapped to whatsapp_opt_out, on forms that carry one.
    # It can only refuse: a tick no longer supplies a number, because the phone
    # field is not a WhatsApp number and never was. Giving one in a WhatsApp
    # field is the opt-in; this is how somebody takes it back.
    for field_id, lead_field in mapping.items():
        if lead_field != 'whatsapp_opt_out':
            continue
        mapped['whatsapp_opt_out'] = not _consent_given(
            (submission.data or {}).get(field_id)
        )
        used_field_ids.add(field_id)


    for field_id, val in (submission.data or {}).items():
        if val in (None, '') or field_id in used_field_ids:
            continue
        fdef = field_defs.get(field_id, {})
        ftype = fdef.get('type', '')
        flabel = fdef.get('label', '').lower()

        # A WhatsApp-labelled field is resolved by its type, and before
        # TYPE_AUTO_MAP: a WhatsApp *number* is a phone-type field, so without
        # this it would claim `phone` and the real phone field would be pushed
        # out into notes.
        if any(kw in flabel for kw in WHATSAPP_LABEL_KEYWORDS):
            if ftype == 'checkbox':
                if 'whatsapp_opt_out' not in mapped:
                    mapped['whatsapp_opt_out'] = not _consent_given(val)
                    used_field_ids.add(field_id)
                continue
            if ftype == 'phone':
                if 'whatsapp_phone' not in mapped:
                    formatted = _format_submission_display_value(val)
                    if formatted is not None:
                        mapped['whatsapp_phone'] = formatted
                        used_field_ids.add(field_id)
                continue

        auto_lead_field = TYPE_AUTO_MAP.get(ftype)
        if auto_lead_field and auto_lead_field not in mapped:
            formatted = _format_submission_display_value(val)
            if formatted is not None:
                mapped[auto_lead_field] = formatted
                used_field_ids.add(field_id)
                continue

        for keywords, lead_field in LABEL_AUTO_MAP:
            if lead_field in mapped or field_id in used_field_ids:
                continue
            if any(kw in flabel for kw in keywords):
                formatted = _format_submission_display_value(val)
                if formatted is not None:
                    mapped[lead_field] = formatted
                    used_field_ids.add(field_id)
                break

    # Not ticking the box is an answer, and it means no. Lead.whatsapp_number
    # falls back to `phone` when whatsapp_phone is empty, and enrollment only
    # excludes whatsapp_opt_out=True — which defaults to False — so leaving it
    # untouched sent WhatsApp messages to people who had declined. Record the
    # refusal explicitly, but only when this form actually asked: a form with no
    # phone or whatsapp field never offered the choice, and a lead that arrives
    # some other way (CSV, manual) is not governed by this form at all.
    if 'whatsapp_opt_out' not in mapped and 'whatsapp_phone' not in mapped:
        form_asked_for_whatsapp = any(
            fdef.get('type') in ('phone', 'whatsapp') for fdef in field_defs.values()
        )
        if form_asked_for_whatsapp:
            mapped['whatsapp_opt_out'] = True

    if 'email' not in mapped:
        for field_id, val in (submission.data or {}).items():
            if field_id in used_field_ids:
                continue
            if isinstance(val, str) and '@' in val and '.' in val.split('@')[-1]:
                mapped['email'] = val
                used_field_ids.add(field_id)
                break

    for field_id, val in (submission.data or {}).items():
        if field_id in used_field_ids:
            continue
        fdef = field_defs.get(field_id, {})
        if fdef.get('type') in NON_INPUT_FORM_TYPES:
            continue
        formatted = _format_submission_display_value(val)
        if formatted is None:
            continue
        label = fdef.get('label') or field_id
        notes_lines.append(f'{label}: {formatted}')

    _merge_notes_lines(mapped, notes_lines)
    return mapped


def resolve_lead_status_slug(form: 'Form') -> str:
    from apps.leads.services.lead_status_service import (
        get_default_status_slug,
        validate_lead_status_slug,
    )

    workspace_id = form.workspace_id
    configured = (form.settings or {}).get('default_lead_status')
    if configured:
        try:
            return validate_lead_status_slug(workspace_id, str(configured).strip())
        except ValueError:
            pass
    return get_default_status_slug(workspace_id)


def resolve_submission_event(form: 'Form', submission: 'FormSubmission'):
    """Use submission.event if set; otherwise form default_event_id."""
    if submission.event_id:
        return submission.event

    default_id = (form.settings or {}).get('default_event_id')
    if not default_id:
        return None

    from apps.events.models.event import Event

    return Event.objects.filter(
        id=default_id,
        workspace_id=form.workspace_id,
    ).first()


def submission_to_lead(
    form: 'Form',
    submission: 'FormSubmission',
    *,
    captured_by=None,
) -> 'Lead':
    """
    Create a Lead from submission data. Idempotent: raises ValueError if already converted.
    """
    from apps.leads.models.lead import Lead
    from apps.leads.models.person import Person
    from apps.leads.services.person_merge import get_or_create_person_by_email

    if submission.converted_to_lead:
        raise ValueError('Already converted to lead.')

    mapped = build_mapped_fields(form, submission)
    custom_fields_data = build_mapped_custom_fields(form, submission)

    first_name = mapped.pop('first_name', '')
    last_name = mapped.pop('last_name', '')
    email = mapped.get('email', '')
    company = mapped.get('company', '')
    linkedin_url = (mapped.get('linkedin_url') or '').strip()

    # A placeholder name is not an identity: only a submitted first name is.
    identity_first_name = first_name
    if not first_name:
        first_name = email.split('@')[0] if email else 'Unknown'
    display_name = f'{first_name} {last_name}'.strip()

    event = resolve_submission_event(form, submission)
    status_slug = resolve_lead_status_slug(form)

    person_defaults = {
        'full_name': display_name or first_name,
        'current_company': company,
        'linkedin_url': linkedin_url,
        'first_seen_event': event,
        'last_seen_event': event,
        'total_events_attended': 1,
    }

    from apps.leads.services.lead_dedup import find_duplicate_lead
    from apps.leads.services.person_identity import (
        find_person_by_email,
        person_matches_first_name,
    )

    # Name + Company identify the lead; a form without a company field (or a
    # name) falls back to matching on email.
    existing = find_duplicate_lead(
        form.workspace_id,
        name=f'{identity_first_name} {last_name}'.strip() if identity_first_name else '',
        company=company,
        email=email or '',
        event_id=event.id if event else None,
    )
    holder = find_person_by_email(email) if email and not existing else None
    if existing:
        person = existing.person
    elif holder and person_matches_first_name(holder, identity_first_name):
        person = holder
        updates = []
        if display_name:
            person.full_name = display_name
            updates.append('full_name')
        if company:
            person.current_company = company
            updates.append('current_company')
        if linkedin_url and not person.linkedin_url:
            person.linkedin_url = linkedin_url
            updates.append('linkedin_url')
        if updates:
            person.save(update_fields=updates)
    elif email and holder is None:
        person, _ = get_or_create_person_by_email(
            email,
            defaults=person_defaults,
        )
    else:
        # No email, or the email belongs to a person under another name: a
        # person of their own, with the email kept on the lead.
        person = Person.objects.create(**person_defaults)

    lead_kwargs = {
        'workspace': form.workspace,
        'workspace_assignment_source': 'explicit',
        'person': person,
        'event': event,
        'source': 'form',
        'captured_by': captured_by,
        'status': status_slug,
        'first_name': first_name,
        'last_name': last_name,
        'display_name': display_name or first_name,
        'email': email or None,
        'custom_fields_data': custom_fields_data,
        'raw_payload': {
            'form_id': str(form.id),
            'form_name': form.name,
            'submission_id': str(submission.id),
            'attribution': submission.attribution or {},
        },
        **{k: v for k, v in mapped.items() if k != 'email'},
    }
    if any(mapped.get(f) for f in ('city', 'state', 'country')):
        lead_kwargs['location_source'] = 'contact'

    from apps.leads.services.lead_recapture import recapture_lead

    if existing:
        incoming_data = {
            **lead_kwargs,
            'first_name': first_name,
            'last_name': last_name,
            'display_name': display_name or first_name,
            'email': email or None,
            'source': 'form',
            'custom_fields_data': custom_fields_data,
            **{k: v for k, v in mapped.items() if k != 'email'},
        }
        lead = recapture_lead(
            existing,
            incoming_data=incoming_data,
            user=captured_by,
            source='form',
        )
        submission.converted_to_lead = True
        submission.lead = lead
        submission.save(update_fields=['converted_to_lead', 'lead'])
        from apps.events.services.activation_attendance import (
            apply_form_attribution_to_lead,
        )

        apply_form_attribution_to_lead(lead, submission.attribution)
        incoming_notes = (incoming_data.get("notes") or "").strip()
        if incoming_notes:
            from apps.leads.models.note import LeadNote
            from apps.leads.services.lead_notes import add_lead_note

            if not LeadNote.objects.filter(lead=lead, body=incoming_notes).exists():
                add_lead_note(
                    lead=lead,
                    body=incoming_notes,
                    created_by=captured_by,
                    sync_legacy=False,
                )
        return lead

    lead = Lead.objects.create(**lead_kwargs)
    submission.converted_to_lead = True
    submission.lead = lead
    submission.save(update_fields=['converted_to_lead', 'lead'])
    from apps.events.services.activation_attendance import (
        apply_form_attribution_to_lead,
    )

    apply_form_attribution_to_lead(lead, submission.attribution)
    if (lead.notes or "").strip():
        from apps.leads.services.lead_notes import seed_lead_note_from_legacy

        seed_lead_note_from_legacy(lead=lead, created_by=captured_by)

    from apps.leads.services.lead_activity_log import log_lead_created

    log_lead_created(lead, user=captured_by, via=form.name or "form")

    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=lead.workspace_id,
            event_type='lead.created',
            payload={
                'lead_id': str(lead.id),
                'actor_id': str(captured_by.id) if captured_by else None,
                'display_name': lead.display_name or lead.email,
                'target_url': (
                    f'/events/{lead.workspace_id}/leads/{lead.slug or lead.id}'
                ),
            },
        )
    except Exception:
        logger.exception('Failed to emit lead.created for form lead %s', lead.id)

    return lead


def should_auto_convert(form: 'Form', submission: 'FormSubmission') -> bool:
    from apps.forms.models import FormModule

    if form.module != FormModule.LEADS:
        return False
    if submission.is_spam:
        return False
    if submission.converted_to_lead:
        return False
    return bool((form.settings or {}).get('auto_convert_to_lead'))


def maybe_auto_convert_submission(form: 'Form', submission: 'FormSubmission'):
    if not should_auto_convert(form, submission):
        return None
    try:
        return submission_to_lead(form, submission, captured_by=None)
    except ValueError:
        return None
    except DatabaseError:
        logger.exception(
            'Auto-convert failed for submission %s (form %s)',
            submission.id,
            form.id,
        )
        return None
