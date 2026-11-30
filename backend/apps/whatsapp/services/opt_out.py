"""Honour "stop messaging me" when it arrives as a WhatsApp reply.

The webhook only ever handled button presses, so a text reply — which is what
STOP is — fell through untouched and the campaigns carried on. Meta's Business
Messaging Policy requires opt-outs to be honoured, and because every workspace
sends from one shared number, one person's unanswered STOP degrades the quality
rating for every customer on the platform.

Suppression is by phone number and global (see WhatsAppSuppression); the per-lead
`whatsapp_opt_out` flag is still set alongside it so existing audience filters,
previews and counts keep reflecting the truth without every one of them having to
learn about a second table.
"""

from __future__ import annotations

import logging
import re

from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

#: Words that mean "stop", normalised to lowercase and stripped of punctuation.
#: English is what Meta's own tooling recognises, but attendees answer in the
#: language the message felt like — an Indian event list replies in Tamil and
#: Hindi as readily as English, and "வேண்டாம்" has to count.
STOP_KEYWORDS = frozenset({
    'stop', 'unsubscribe', 'end', 'quit', 'cancel', 'stopall', 'optout',
    'opt out', 'remove me', 'stop messaging', 'stop messages',
    'do not message', 'dont message', "don't message", 'no more messages',
    'unsub',
    # Tamil
    'வேண்டாம்', 'நிறுத்து', 'நிறுத்துங்கள்', 'வேண்டாம',
    'vendam', 'vendaam', 'niruthu', 'niruthunga',
    # Hindi
    'बंद', 'बंद करो', 'रोको', 'मत भेजो',
    'band karo', 'band', 'roko', 'mat bhejo',
})

#: Words that mean "start messaging me again".
START_KEYWORDS = frozenset({
    'start', 'unstop', 'resume', 'subscribe', 'optin', 'opt in',
})

#: Meta error codes that mean the recipient will not receive anything from us
#: again — treated as an opt-out they expressed by blocking rather than typing.
#: 131050: user has not accepted / has stopped marketing messages.
#: 131026: message undeliverable (not on WhatsApp, or has blocked the sender).
BLOCKED_ERROR_CODES = frozenset({131050, 131026})

#: Longest reply we will scan. A stop keyword is short; anything longer is a
#: conversation, and matching inside it would opt people out for saying
#: "I could not stop laughing".
MAX_KEYWORD_TEXT_LENGTH = 40

_PUNCTUATION = re.compile(r'[^\w\s஀-௿ऀ-ॿ]+', re.UNICODE)


def normalize_reply_text(text: str | None) -> str:
    """Lowercase, strip punctuation and collapse whitespace."""
    if not text:
        return ''
    cleaned = _PUNCTUATION.sub(' ', str(text))
    return ' '.join(cleaned.lower().split())


def _matches(text: str, keywords: frozenset) -> bool:
    """Whether a short reply is one of these keywords.

    Exact match on the whole reply, not a substring search: "stop" inside a
    longer sentence is usually not a request to be removed, and unsubscribing
    somebody who did not ask is its own kind of failure.
    """
    if not text or len(text) > MAX_KEYWORD_TEXT_LENGTH:
        return False
    return text in keywords


def is_stop_keyword(text: str | None) -> bool:
    return _matches(normalize_reply_text(text), STOP_KEYWORDS)


def is_start_keyword(text: str | None) -> bool:
    return _matches(normalize_reply_text(text), START_KEYWORDS)


def is_suppressed(phone: str | None) -> bool:
    """Whether this number has asked not to be messaged, in any workspace."""
    from apps.whatsapp.models import WhatsAppSuppression
    from apps.whatsapp.utils import format_phone_for_whatsapp

    key = format_phone_for_whatsapp(phone or '')
    if not key:
        return False
    return WhatsAppSuppression.objects.filter(
        phone=key, released_at__isnull=True,
    ).exists()


def suppressed_numbers(phones) -> set:
    """The suppressed subset of many numbers, in one query.

    A per-number check inside an enrolment loop would be one query per person.
    """
    from apps.whatsapp.models import WhatsAppSuppression
    from apps.whatsapp.utils import format_phone_for_whatsapp

    keys = {format_phone_for_whatsapp(p or '') for p in phones or []}
    keys.discard(None)
    keys.discard('')
    if not keys:
        return set()
    return set(
        WhatsAppSuppression.objects.filter(
            phone__in=keys, released_at__isnull=True,
        ).values_list('phone', flat=True)
    )


def _matching_leads(phone_key: str):
    """Every lead row holding this number, across all workspaces.

    Best-effort, and deliberately so. `phone_match_variants` builds digit forms
    ('91…', '+91…', national) and matches them exactly, so a row stored with
    spacing or dashes — '+91 90000 00041', typed that way into a form — is not
    found, despite the helper's docstring claiming otherwise. That gap is
    pre-existing and shared with the RSVP receivers, invitation creation and
    enrolment, so widening it belongs in its own change rather than here.

    It does not weaken the opt-out. The per-lead flag is what keeps audience
    previews and counts honest; the guarantee that nothing is *sent* comes from
    `is_suppressed`, which normalises the outgoing number at send time and so
    matches however the row happened to be stored. See the send-time check in
    apps/whatsapp/services/meta_api.py.
    """
    from django.db.models import Q

    from apps.leads.models.lead import Lead
    from apps.whatsapp.utils import phone_match_variants

    variants = phone_match_variants(phone_key)
    if not variants:
        return Lead.objects.none()
    return Lead.objects.filter(
        Q(phone__in=variants) | Q(whatsapp_phone__in=variants)
    )


@transaction.atomic
def suppress_number(
    phone: str | None,
    *,
    reason: str = 'stop_keyword',
    original_text: str = '',
    workspace=None,
) -> bool:
    """Stop messaging this number everywhere. True when it was newly suppressed.

    Three things have to happen together, which is why this is one function and
    one transaction: the number is suppressed globally, every lead row holding it
    is flagged so audience previews and counts agree, and anything already
    scheduled for those leads is cancelled. Doing only the first would leave
    queued sends to fire anyway.
    """
    from apps.whatsapp.models import WhatsAppSuppression
    from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment
    from apps.whatsapp.utils import format_phone_for_whatsapp, mask_phone

    key = format_phone_for_whatsapp(phone or '')
    if not key:
        logger.warning(
            'Cannot suppress an unusable WhatsApp number: %s',
            mask_phone(phone),
        )
        return False

    suppression, created = WhatsAppSuppression.objects.get_or_create(
        phone=key,
        defaults={
            'reason': reason,
            'original_text': (original_text or '')[:500],
            'source_workspace': workspace,
        },
    )
    if not created and suppression.released_at is not None:
        # They opted back in earlier and have now asked to stop again.
        suppression.released_at = None
        suppression.reason = reason
        suppression.original_text = (original_text or '')[:500]
        suppression.save(update_fields=['released_at', 'reason', 'original_text'])
        created = True

    leads = _matching_leads(key)
    lead_ids = list(leads.values_list('id', flat=True))
    if lead_ids:
        leads.update(whatsapp_opt_out=True)
        WhatsAppCampaignEnrollment.objects.filter(
            lead_id__in=lead_ids,
            status__in=('active', 'waiting_for_condition'),
        ).update(status='unsubscribed', next_send_at=None)

    logger.info(
        'WhatsApp suppression for %s (reason=%s): %d lead(s) opted out',
        mask_phone(key), reason, len(lead_ids),
    )
    return created


@transaction.atomic
def release_number(phone: str | None) -> bool:
    """Let this number be messaged again. True when a suppression was lifted.

    Clears the per-lead flag too, otherwise the audience filters would keep
    excluding someone the suppression list no longer holds.
    """
    from apps.whatsapp.models import WhatsAppSuppression
    from apps.whatsapp.utils import format_phone_for_whatsapp, mask_phone

    key = format_phone_for_whatsapp(phone or '')
    if not key:
        return False

    updated = WhatsAppSuppression.objects.filter(
        phone=key, released_at__isnull=True,
    ).update(released_at=timezone.now())

    _matching_leads(key).update(whatsapp_opt_out=False)

    if updated:
        logger.info('WhatsApp suppression released for %s', mask_phone(key))
    return bool(updated)


def handle_inbound_text(phone: str | None, text: str | None) -> str | None:
    """Route one inbound text reply. Returns 'stopped', 'started', or None.

    None means it was an ordinary message — this function has no opinion on it.
    """
    if is_stop_keyword(text):
        suppress_number(phone, reason='stop_keyword', original_text=text or '')
        return 'stopped'
    if is_start_keyword(text):
        release_number(phone)
        return 'started'
    return None
