"""Consent for people who were added rather than asked.

A form asks the person themselves — the "This is my WhatsApp number" tickbox is
their own opt-in, and leaving it unticked marks the lead opted out. An uploaded
CSV or a pasted list of numbers asks nobody. The only consent that can exist for
those is the uploader's assertion that they already have it.

The platform cannot verify that assertion and should not pretend to. What it can
do is require it to be made explicitly and write it down, so "who said these
people agreed, and when" has an answer. That is the difference between a defence
and a shrug.

The consent is recorded on `Lead.consent_given` / `consent_at`, which already
existed for the email side and were simply unused here. Filling them now also
means that if WhatsApp is ever moved to enforced opt-in, the record for these
contacts is already in place rather than needing a re-consent campaign.
"""

from __future__ import annotations

import logging

from django.utils import timezone

logger = logging.getLogger(__name__)

CONSENT_REQUIRED_ERROR = (
    'Confirm that these contacts have agreed to receive WhatsApp messages '
    'from you before importing them.'
)

#: Multipart form data sends booleans as strings, so a bare truthiness check
#: would accept "false".
_TRUE_VALUES = frozenset({'true', '1', 'yes', 'on'})


def consent_confirmed(data) -> bool:
    """Whether the request carries an explicit consent confirmation."""
    raw = (data or {}).get('consent_confirmed')
    if isinstance(raw, bool):
        return raw
    return str(raw or '').strip().lower() in _TRUE_VALUES


def record_bulk_consent(lead_ids, *, user=None, source: str = 'import') -> int:
    """Write the uploader's confirmation onto the leads it covers.

    Only ever sets consent — never clears it — so re-importing somebody who
    had already given it themselves through a form does not overwrite the
    stronger record with a weaker one.
    """
    from apps.leads.models.lead import Lead

    if not lead_ids:
        return 0

    updated = Lead.objects.filter(
        id__in=lead_ids, consent_given=False,
    ).update(consent_given=True, consent_at=timezone.now())

    logger.info(
        'Recorded asserted WhatsApp consent for %d lead(s) via %s by user %s',
        updated, source, getattr(user, 'id', None),
    )
    return updated
