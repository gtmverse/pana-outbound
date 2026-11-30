"""Settings and HubSpot field names for Olai lifecycle emails."""

from __future__ import annotations

import datetime as dt

from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime

# The HubSpot forms take only `email`. The olai_* names are contact
# properties, written only when HUBSPOT_OLAI_SYNC_CONTACT_PROPERTIES is on.
FIELD_EMAIL = 'email'
FIELD_USER_ID = 'olai_user_id'
FIELD_FIRST_NAME = 'olai_first_name'
FIELD_RESUME_STEP = 'olai_resume_step'
FIELD_RESUME_URL = 'olai_resume_url'
HUBSPOT_OPTOUT_PROPERTY = 'hs_email_optout'


def lifecycle_enabled() -> bool:
    return bool(getattr(settings, 'OLAI_LIFECYCLE_EMAILS_ENABLED', False))


def release_cutoff() -> dt.datetime | None:
    raw = (getattr(settings, 'OLAI_LIFECYCLE_CUTOFF', '') or '').strip()
    if not raw:
        return None
    parsed = parse_datetime(raw)
    if parsed is None:
        try:
            parsed = dt.datetime.combine(dt.date.fromisoformat(raw), dt.time.min)
        except ValueError:
            return None
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, dt.timezone.utc)
    return parsed


def hubspot_configured() -> bool:
    return bool(
        (getattr(settings, 'HUBSPOT_PANA_PORTAL_ID', '') or '').strip()
        and (getattr(settings, 'HUBSPOT_PANA_PRIVATE_APP_TOKEN', '') or '').strip()
    )


def sync_contact_properties_enabled() -> bool:
    return bool(getattr(settings, 'HUBSPOT_OLAI_SYNC_CONTACT_PROPERTIES', False))


def form_id_for(email_type: str) -> str:
    from apps.olai_lifecycle.models import LifecycleEmailSend

    key = {
        LifecycleEmailSend.WELCOME: 'HUBSPOT_OLAI_WELCOME_FORM_ID',
        LifecycleEmailSend.INCOMPLETE_SIGNUP: 'HUBSPOT_OLAI_REMINDER_FORM_ID',
    }.get(email_type)
    return (getattr(settings, key, '') or '').strip() if key else ''


def ready_to_send(email_type: str) -> bool:
    return (
        lifecycle_enabled()
        and release_cutoff() is not None
        and hubspot_configured()
        and bool(form_id_for(email_type))
    )


def welcome_flow_live() -> bool:
    """True once the HubSpot welcome replaces the legacy Olai signup welcome email."""
    from apps.olai_lifecycle.models import LifecycleEmailSend

    return ready_to_send(LifecycleEmailSend.WELCOME)
