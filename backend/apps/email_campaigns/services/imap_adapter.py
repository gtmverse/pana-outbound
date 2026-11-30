"""IMAP inbox inspection for SMTP mailbox reply detection."""

from __future__ import annotations

import email
import imaplib
import logging
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone
from email.header import decode_header
from email.utils import parseaddr, parsedate_to_datetime
from typing import Any

from apps.email_campaigns.services.smtp_adapter import (
    SmtpValidationError,
    trust_configured_host,
    validate_smtp_encryption,
    validate_smtp_host,
)

logger = logging.getLogger(__name__)

IMAP_CONNECT_TIMEOUT = 20
ALLOWED_IMAP_PORTS = frozenset({143, 993})

IMAP_PRESETS: dict[str, dict[str, Any]] = {
    'zoho': {
        'imap_host': 'imap.zoho.com',
        'imap_port': 993,
        'imap_encryption': 'ssl',
    },
    'zoho_eu': {
        'imap_host': 'imap.zoho.eu',
        'imap_port': 993,
        'imap_encryption': 'ssl',
    },
    'custom': {
        'imap_host': '',
        'imap_port': 993,
        'imap_encryption': 'ssl',
    },
}

_OOO_SUBJECT_RE = re.compile(
    r'\b(out\s+of\s+office|automatic\s+reply|auto[\s-]?reply|vacation|away\s+from)\b',
    re.I,
)


@dataclass
class ImapSettings:
    host: str
    port: int
    encryption: str  # ssl | starttls | none
    username: str
    password: str


def validate_imap_port(port: Any) -> int:
    try:
        value = int(port)
    except (TypeError, ValueError) as exc:
        raise SmtpValidationError('IMAP port must be an integer') from exc
    if value not in ALLOWED_IMAP_PORTS:
        raise SmtpValidationError(
            f'IMAP port must be one of: {", ".join(str(p) for p in sorted(ALLOWED_IMAP_PORTS))}'
        )
    return value


def normalize_message_id(value: str) -> str:
    mid = (value or '').strip()
    if not mid:
        return ''
    if not mid.startswith('<'):
        mid = f'<{mid}'
    if not mid.endswith('>'):
        mid = f'{mid}>'
    return mid


def apply_imap_preset(preset: str, config: dict[str, Any] | None = None) -> dict[str, Any]:
    key = (preset or 'custom').strip().lower()
    base = dict(IMAP_PRESETS.get(key) or IMAP_PRESETS['custom'])
    incoming = {k: v for k, v in (config or {}).items() if v not in (None, '')}
    merged = {**base, **incoming}
    if key != 'custom':
        for field in ('imap_host', 'imap_port', 'imap_encryption'):
            if not incoming.get(field):
                merged[field] = base[field]
    return merged


def parse_imap_fields(
    data: dict[str, Any],
    *,
    preset: str,
    smtp_username: str,
) -> dict[str, Any] | None:
    """
    Parse optional IMAP reply-tracking fields from SMTP create/update payload.

    Returns None when IMAP is disabled / not requested.
    """
    enabled_raw = data.get('imap_enabled')
    if enabled_raw in (None, '', False, 'false', '0', 0):
        # Legacy: if imap_host provided without flag, treat as enabled.
        if not (data.get('imap_host') or '').strip():
            return None
        enabled = True
    else:
        enabled = bool(enabled_raw) and str(enabled_raw).lower() not in {'false', '0'}

    if not enabled:
        return None

    merged = apply_imap_preset(
        preset,
        {
            'imap_host': data.get('imap_host'),
            'imap_port': data.get('imap_port'),
            'imap_encryption': data.get('imap_encryption'),
        },
    )
    host = validate_smtp_host(merged.get('imap_host') or '')
    port = validate_imap_port(merged.get('imap_port') or 993)
    encryption = validate_smtp_encryption(merged.get('imap_encryption') or 'ssl')
    username = (data.get('imap_username') or smtp_username or '').strip()
    if not username:
        raise SmtpValidationError('IMAP username is required when reply tracking is enabled')

    return {
        'imap_enabled': True,
        'imap_host': host,
        'imap_port': port,
        'imap_encryption': encryption,
        'imap_username': username,
    }


def imap_settings_from_connection(connection) -> ImapSettings | None:
    config = connection.config or {}
    if not config.get('imap_enabled') and not config.get('imap_host'):
        return None
    host = (config.get('imap_host') or '').strip()
    if not host:
        return None

    creds = connection.credentials or {}
    password = (
        creds.get('imap_password')
        or creds.get('password')
        or creds.get('app_password')
        or ''
    )
    if not password:
        raise SmtpValidationError('IMAP password is not configured')

    username = (
        config.get('imap_username')
        or config.get('username')
        or connection.email_address
        or ''
    ).strip()
    return ImapSettings(
        host=trust_configured_host(host),
        port=validate_imap_port(config.get('imap_port') or 993),
        encryption=validate_smtp_encryption(config.get('imap_encryption') or 'ssl'),
        username=username,
        password=password,
    )


def _open_imap(settings: ImapSettings) -> imaplib.IMAP4:
    if settings.encryption == 'ssl':
        client = imaplib.IMAP4_SSL(
            settings.host,
            settings.port,
            timeout=IMAP_CONNECT_TIMEOUT,
        )
    else:
        client = imaplib.IMAP4(
            settings.host,
            settings.port,
            timeout=IMAP_CONNECT_TIMEOUT,
        )
        if settings.encryption == 'starttls':
            client.starttls()
    client.login(settings.username, settings.password)
    return client


def test_imap_connection(settings: ImapSettings) -> None:
    client = _open_imap(settings)
    try:
        status, _ = client.select('INBOX', readonly=True)
        if status != 'OK':
            raise SmtpValidationError('Could not open IMAP INBOX')
    finally:
        try:
            client.logout()
        except Exception:
            pass


def _decode_header_value(raw: str | None) -> str:
    if not raw:
        return ''
    parts = []
    for chunk, charset in decode_header(raw):
        if isinstance(chunk, bytes):
            parts.append(chunk.decode(charset or 'utf-8', errors='replace'))
        else:
            parts.append(chunk)
    return ''.join(parts)


def _is_out_of_office(msg: email.message.Message) -> bool:
    auto = (msg.get('Auto-Submitted') or '').strip().lower()
    if auto and auto not in {'no'}:
        return True
    precedence = (msg.get('Precedence') or '').strip().lower()
    if precedence in {'bulk', 'junk', 'auto_reply', 'list'}:
        return True
    subject = _decode_header_value(msg.get('Subject'))
    return bool(_OOO_SUBJECT_RE.search(subject))


def _from_is_lead(from_header: str, lead_email: str) -> bool:
    lead = (lead_email or '').strip().lower()
    if not lead:
        return True
    _, from_addr = parseaddr(from_header or '')
    from_addr = (from_addr or '').strip().lower()
    if not from_addr:
        return False
    return lead == from_addr or lead in from_addr or from_addr in lead


def _message_matches_reply(
    msg: email.message.Message,
    *,
    our_message_id: str,
    lead_email: str,
    related_message_ids=None,
) -> bool:
    """Match threaded replies to our Message-ID or any related reply MIME (ignore OOO)."""
    if _is_out_of_office(msg):
        return False

    bares = set()
    for raw in list(related_message_ids or []) + ([our_message_id] if our_message_id else []):
        bare = normalize_message_id(raw).strip('<>').lower()
        if bare:
            bares.add(bare)
    if not bares:
        return False

    in_reply = (msg.get('In-Reply-To') or '').lower()
    references = (msg.get('References') or '').lower()
    if not any(bare in in_reply or bare in references for bare in bares):
        return False

    return _from_is_lead(msg.get('From') or '', lead_email)


def imap_has_bounce(
    settings: ImapSettings,
    *,
    mime_message_id: str,
    recipient_email: str = '',
    sent_at: datetime | None = None,
    lookback_days: int = 14,
) -> str | None:
    """
    Return 'hard' / 'soft' if INBOX has a bounce for our Message-ID, else None.
    """
    from apps.email_campaigns.services.bounce_classify import (
        classify_bounce_headers,
        headers_reference_message,
    )

    our_id = normalize_message_id(mime_message_id)
    bare = our_id.strip('<>')
    if not bare:
        return None

    since = sent_at or (datetime.now(dt_timezone.utc) - timedelta(days=lookback_days))
    if since.tzinfo is None:
        since = since.replace(tzinfo=dt_timezone.utc)
    since_date = (since - timedelta(days=1)).strftime('%d-%b-%Y')

    client = _open_imap(settings)
    try:
        status, _ = client.select('INBOX', readonly=True)
        if status != 'OK':
            return None

        candidates: set[bytes] = set()
        searches = [
            f'(HEADER In-Reply-To "{our_id}")',
            f'(HEADER References "{bare}")',
            f'(OR SUBJECT "Undeliverable" SUBJECT "Delivery Status" SINCE {since_date})',
            f'(OR FROM "mailer-daemon" FROM "postmaster" SINCE {since_date})',
        ]
        if recipient_email:
            searches.append(
                f'(OR SUBJECT "Undelivered" TEXT "{recipient_email}" SINCE {since_date})'
            )

        for criteria in searches:
            try:
                st, data = client.search(None, criteria)
            except imaplib.IMAP4.error:
                logger.debug('IMAP bounce search failed for %s', criteria, exc_info=True)
                continue
            if st != 'OK' or not data or not data[0]:
                continue
            for uid in data[0].split():
                candidates.add(uid)

        for uid in list(candidates)[:80]:
            st, fetched = client.fetch(uid, '(RFC822.HEADER BODY.PEEK[TEXT]<0.1500>)')
            if st != 'OK' or not fetched:
                continue
            header_raw = b''
            body_snip = ''
            for part in fetched:
                if not isinstance(part, tuple) or len(part) < 2:
                    continue
                meta = part[0]
                payload = part[1]
                if not isinstance(payload, (bytes, bytearray)):
                    continue
                meta_s = meta.decode('utf-8', errors='ignore') if isinstance(meta, bytes) else str(meta)
                if 'BODY' in meta_s.upper() and 'HEADER' not in meta_s.upper():
                    body_snip = bytes(payload).decode('utf-8', errors='replace')
                else:
                    header_raw = bytes(payload)

            if not header_raw:
                continue
            msg = email.message_from_bytes(header_raw)
            bounce_kind = classify_bounce_headers(
                from_header=msg.get('From') or '',
                subject=_decode_header_value(msg.get('Subject')),
                content_type=msg.get('Content-Type') or '',
                body_snippet=body_snip,
            )
            if not bounce_kind:
                continue
            if headers_reference_message(
                in_reply_to=msg.get('In-Reply-To') or '',
                references=msg.get('References') or '',
                body_snippet=body_snip,
                our_message_id=our_id,
            ):
                return bounce_kind
            # Subject bounce + recipient mention without message-id (some MTAs)
            if recipient_email and recipient_email.lower() in body_snip.lower():
                return bounce_kind
        return None
    finally:
        try:
            client.logout()
        except Exception:
            pass


def imap_has_reply(
    settings: ImapSettings,
    *,
    mime_message_id: str,
    lead_email: str,
    sent_at: datetime | None = None,
    lookback_days: int = 30,
) -> bool:
    """
    Return True if INBOX contains a non-OOO reply matching our Message-ID / lead.
    """
    return (
        imap_find_reply(
            settings,
            mime_message_id=mime_message_id,
            lead_email=lead_email,
            sent_at=sent_at,
            lookback_days=lookback_days,
        )
        is not None
    )


def imap_find_reply(
    settings: ImapSettings,
    *,
    mime_message_id: str,
    lead_email: str,
    sent_at: datetime | None = None,
    lookback_days: int = 30,
    related_mime_message_ids=None,
    exclude_provider_message_ids=None,
    exclude_mime_message_ids=None,
) -> dict | None:
    """Return reply metadata + body for the next matching IMAP reply."""
    our_id = normalize_message_id(mime_message_id)
    related_ids = [
        normalize_message_id(m)
        for m in (
            list(related_mime_message_ids or [])
            + ([our_id] if our_id else [])
        )
        if m
    ]
    if not related_ids and not lead_email:
        return None

    since = sent_at or (datetime.now(dt_timezone.utc) - timedelta(days=lookback_days))
    if since.tzinfo is None:
        since = since.replace(tzinfo=dt_timezone.utc)
    since_date = (since - timedelta(days=1)).strftime('%d-%b-%Y')
    skip_providers = {
        (p or '').strip() for p in (exclude_provider_message_ids or []) if p
    }
    skip_mimes = {
        normalize_message_id(m).strip('<>').lower()
        for m in (exclude_mime_message_ids or [])
        if m
    }
    skip_mimes.discard('')

    client = _open_imap(settings)
    try:
        status, _ = client.select('INBOX', readonly=True)
        if status != 'OK':
            return None

        candidates: set[bytes] = set()
        searches: list[str] = []
        for related in related_ids:
            bare = related.strip('<>')
            if bare:
                searches.append(f'(HEADER In-Reply-To "{related}")')
                searches.append(f'(HEADER References "{bare}")')
        if lead_email:
            searches.append(f'(FROM "{lead_email}" SINCE {since_date})')

        for criteria in searches:
            try:
                st, data = client.search(None, criteria)
            except imaplib.IMAP4.error:
                logger.debug('IMAP search failed for criteria %s', criteria, exc_info=True)
                continue
            if st != 'OK' or not data or not data[0]:
                continue
            for uid in data[0].split():
                candidates.add(uid)

        for uid in list(candidates)[:80]:
            provider_id = (
                uid.decode('ascii', errors='ignore')
                if isinstance(uid, (bytes, bytearray))
                else str(uid)
            )
            if provider_id in skip_providers:
                continue
            st, fetched = client.fetch(uid, '(RFC822)')
            if st != 'OK' or not fetched or not fetched[0]:
                continue
            raw = fetched[0][1]
            if not isinstance(raw, (bytes, bytearray)):
                continue
            msg = email.message_from_bytes(raw)
            mime_id = msg.get('Message-ID') or ''
            if normalize_message_id(mime_id).strip('<>').lower() in skip_mimes:
                continue
            msg_date = None
            try:
                if msg.get('Date'):
                    msg_date = parsedate_to_datetime(msg.get('Date'))
                    if msg_date and msg_date.tzinfo is None:
                        msg_date = msg_date.replace(tzinfo=dt_timezone.utc)
            except (TypeError, ValueError, IndexError):
                msg_date = None
            if msg_date and sent_at and msg_date < (sent_at - timedelta(minutes=1)):
                continue
            if not _message_matches_reply(
                msg,
                our_message_id=our_id,
                lead_email=lead_email,
                related_message_ids=related_ids,
            ):
                continue

            from_name, from_email = parseaddr(msg.get('From') or '')
            text_body, html_body = '', ''
            if msg.is_multipart():
                for part in msg.walk():
                    ctype = (part.get_content_type() or '').lower()
                    try:
                        payload = part.get_payload(decode=True) or b''
                        decoded = payload.decode(
                            part.get_content_charset() or 'utf-8',
                            errors='replace',
                        )
                    except Exception:
                        continue
                    if ctype == 'text/plain' and not text_body:
                        text_body = decoded
                    elif ctype == 'text/html' and not html_body:
                        html_body = decoded
            else:
                try:
                    payload = msg.get_payload(decode=True) or b''
                    decoded = payload.decode(
                        msg.get_content_charset() or 'utf-8',
                        errors='replace',
                    )
                except Exception:
                    decoded = ''
                if (msg.get_content_type() or '').lower() == 'text/html':
                    html_body = decoded
                else:
                    text_body = decoded

            snippet = (text_body or html_body or '')[:500].strip()
            return {
                'provider_message_id': uid.decode('ascii', errors='ignore')
                if isinstance(uid, (bytes, bytearray))
                else str(uid),
                'mime_message_id': msg.get('Message-ID') or '',
                'from_email': (from_email or '').strip(),
                'from_name': (from_name or '').strip(),
                'subject': msg.get('Subject') or '',
                'snippet': snippet,
                'body_text': text_body.strip(),
                'body_html': html_body.strip(),
                'received_at': msg_date,
            }
        return None
    finally:
        try:
            client.logout()
        except Exception:
            pass
