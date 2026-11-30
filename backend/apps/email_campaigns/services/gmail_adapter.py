"""Gmail API send + reply inspection adapters."""

from __future__ import annotations

import base64
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import make_msgid

import requests

from apps.email_campaigns.services.token_refresh import TransientProviderError


GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
GMAIL_GET_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/{message_id}'
GMAIL_THREAD_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/threads/{thread_id}'


def build_mime_message(
    *,
    from_email: str,
    from_name: str,
    to_email: str,
    subject: str,
    html: str,
    text: str | None = None,
    message_id: str | None = None,
    extra_headers: dict | None = None,
) -> tuple[str, str]:
    msg = MIMEMultipart('alternative')
    display_from = f'{from_name} <{from_email}>' if from_name else from_email
    msg['From'] = display_from
    msg['To'] = to_email
    msg['Subject'] = subject
    mid = message_id or make_msgid(domain=(from_email.split('@')[-1] or 'pana.space'))
    msg['Message-ID'] = mid
    for key, value in (extra_headers or {}).items():
        if key and value and key not in msg:
            msg[key] = value
    if text:
        msg.attach(MIMEText(text, 'plain', 'utf-8'))
    msg.attach(MIMEText(html, 'html', 'utf-8'))
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode('ascii')
    return raw, mid


def send_gmail_message(access_token: str, raw_message: str) -> str:
    try:
        response = requests.post(
            GMAIL_SEND_URL,
            headers={
                'Authorization': f'Bearer {access_token}',
                'Content-Type': 'application/json',
            },
            json={'raw': raw_message},
            timeout=60,
        )
        if response.status_code == 401:
            raise ValueError('Gmail authorization expired')
        if response.status_code >= 500:
            raise TransientProviderError(response.text)
        if response.status_code == 429:
            raise TransientProviderError('Gmail rate limit exceeded')
        response.raise_for_status()
        return response.json().get('id', '')
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc


def get_gmail_message_meta(access_token: str, message_id: str) -> dict:
    """Return {thread_id, mime_message_id} for a Gmail message."""
    if not message_id:
        return {}
    try:
        response = requests.get(
            GMAIL_GET_URL.format(message_id=message_id),
            headers={'Authorization': f'Bearer {access_token}'},
            params={'format': 'metadata', 'metadataHeaders': ['Message-ID']},
            timeout=30,
        )
        if response.status_code >= 500 or response.status_code == 429:
            raise TransientProviderError(response.text)
        if response.status_code == 401:
            raise ValueError('Gmail authorization expired')
        if not response.ok:
            return {}
        data = response.json()
        headers = {
            (h.get('name') or '').lower(): (h.get('value') or '')
            for h in (data.get('payload') or {}).get('headers') or []
        }
        return {
            'thread_id': data.get('threadId') or '',
            'mime_message_id': headers.get('message-id', ''),
        }
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc


def _header_map(payload: dict | None) -> dict[str, str]:
    return {
        (h.get('name') or '').lower(): (h.get('value') or '')
        for h in (payload or {}).get('headers') or []
    }


def _decode_gmail_body_data(data: str) -> str:
    if not data:
        return ''
    padded = data + '=' * (-len(data) % 4)
    try:
        return base64.urlsafe_b64decode(padded.encode('ascii')).decode('utf-8', errors='replace')
    except Exception:
        return ''


def _extract_gmail_bodies(payload: dict | None) -> tuple[str, str]:
    """Return (text, html) from a Gmail message payload."""
    if not payload:
        return '', ''
    text_out = ''
    html_out = ''

    def walk(part: dict):
        nonlocal text_out, html_out
        mime = (part.get('mimeType') or '').lower()
        body = part.get('body') or {}
        data = body.get('data') or ''
        if mime == 'text/plain' and data and not text_out:
            text_out = _decode_gmail_body_data(data)
        elif mime == 'text/html' and data and not html_out:
            html_out = _decode_gmail_body_data(data)
        for child in part.get('parts') or []:
            walk(child)

    walk(payload)
    return text_out.strip(), html_out.strip()


def _from_matches_lead(from_header: str, lead_email: str) -> bool:
    from email.utils import parseaddr

    lead = (lead_email or '').strip().lower()
    if not lead:
        return False
    _name, addr = parseaddr(from_header or '')
    addr = (addr or '').strip().lower()
    return bool(addr and addr == lead)


def _normalize_mime_bare(value: str) -> str:
    return (value or '').strip().strip('<>').lower()


def _references_our_mime(headers: dict, our_mime: str) -> bool:
    return _references_any_mime(headers, [our_mime] if our_mime else [])


def _references_any_mime(headers: dict, mime_ids) -> bool:
    bares = {_normalize_mime_bare(m) for m in (mime_ids or []) if m}
    bares.discard('')
    if not bares:
        return False
    blob = ' '.join(
        [
            headers.get('in-reply-to') or '',
            headers.get('references') or '',
        ]
    ).lower()
    return any(bare in blob for bare in bares)


def _gmail_is_auto_reply(headers: dict) -> bool:
    auto = (headers.get('auto-submitted') or '').strip().lower()
    if auto and auto not in {'no'}:
        return True
    precedence = (headers.get('precedence') or '').strip().lower()
    if precedence in {'bulk', 'junk', 'auto_reply', 'list'}:
        return True
    subj = (headers.get('subject') or '').lower()
    return any(
        token in subj
        for token in (
            'out of office',
            'automatic reply',
            'auto-reply',
            'autoreply',
        )
    )


def find_gmail_reply(
    access_token: str,
    *,
    thread_id: str,
    our_provider_message_id: str = '',
    our_mime_message_id: str = '',
    lead_email: str = '',
    related_mime_message_ids=None,
    exclude_provider_message_ids=None,
    exclude_mime_message_ids=None,
) -> dict | None:
    """
    Return the next inbound reply in the thread, or None.

    Requires From == lead and In-Reply-To/References citing our outbound MIME
    Message-ID or any related reply MIME (so follow-up replies still match).
    Already-stored provider/MIME ids can be excluded to pick up later replies.
    """
    if not thread_id:
        return None
    try:
        response = requests.get(
            GMAIL_THREAD_URL.format(thread_id=thread_id),
            headers={'Authorization': f'Bearer {access_token}'},
            params={
                'format': 'full',
                'metadataHeaders': [
                    'From',
                    'Message-ID',
                    'In-Reply-To',
                    'References',
                    'Subject',
                    'Date',
                    'Auto-Submitted',
                    'Precedence',
                ],
            },
            timeout=45,
        )
        if response.status_code >= 500 or response.status_code == 429:
            raise TransientProviderError(response.text)
        if response.status_code == 401:
            raise ValueError('Gmail authorization expired')
        if not response.ok:
            return None

        our_provider = (our_provider_message_id or '').strip()
        related_mimes = [
            m
            for m in (
                list(related_mime_message_ids or [])
                + ([our_mime_message_id] if our_mime_message_id else [])
            )
            if m
        ]
        skip_providers = {
            (p or '').strip() for p in (exclude_provider_message_ids or []) if p
        }
        if our_provider:
            skip_providers.add(our_provider)
        skip_mimes = {
            _normalize_mime_bare(m) for m in (exclude_mime_message_ids or []) if m
        }
        skip_mimes.discard('')

        for message in response.json().get('messages') or []:
            msg_id = message.get('id') or ''
            if msg_id and msg_id in skip_providers:
                continue
            payload = message.get('payload') or {}
            headers = _header_map(payload)
            mime_id = headers.get('message-id') or ''
            if _normalize_mime_bare(mime_id) in skip_mimes:
                continue
            frm = headers.get('from') or ''
            from_lead = _from_matches_lead(frm, lead_email)
            threaded = _references_any_mime(headers, related_mimes)
            if not from_lead or not threaded:
                continue
            if _gmail_is_auto_reply(headers):
                continue

            from email.utils import parseaddr

            from_name, from_email = parseaddr(frm)
            text_body, html_body = _extract_gmail_bodies(payload)
            return {
                'provider_message_id': msg_id,
                'mime_message_id': mime_id,
                'from_email': (from_email or '').strip(),
                'from_name': (from_name or '').strip(),
                'subject': headers.get('subject') or '',
                'snippet': (message.get('snippet') or '').strip(),
                'body_text': text_body,
                'body_html': html_body,
                'received_at': None,
            }
        return None
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc


def gmail_thread_has_reply(
    access_token: str,
    *,
    thread_id: str,
    our_message_id: str,
    lead_email: str,
    our_mime_message_id: str = '',
) -> bool:
    """True if the thread has a message from the lead after our send."""
    return (
        find_gmail_reply(
            access_token,
            thread_id=thread_id,
            our_provider_message_id=our_message_id,
            our_mime_message_id=our_mime_message_id or '',
            lead_email=lead_email,
        )
        is not None
    )


def gmail_thread_has_bounce(
    access_token: str,
    *,
    thread_id: str,
    our_message_id: str,
    mime_message_id: str = '',
) -> str | None:
    """Return 'hard'/'soft' if the thread contains a bounce for our send."""
    from apps.email_campaigns.services.bounce_classify import (
        classify_bounce_headers,
        headers_reference_message,
    )

    if not thread_id:
        return None
    try:
        response = requests.get(
            GMAIL_THREAD_URL.format(thread_id=thread_id),
            headers={'Authorization': f'Bearer {access_token}'},
            params={
                'format': 'metadata',
                'metadataHeaders': [
                    'From',
                    'Subject',
                    'Content-Type',
                    'In-Reply-To',
                    'References',
                    'Message-ID',
                ],
            },
            timeout=30,
        )
        if response.status_code >= 500 or response.status_code == 429:
            raise TransientProviderError(response.text)
        if response.status_code == 401:
            raise ValueError('Gmail authorization expired')
        if not response.ok:
            return None

        our_mime = (mime_message_id or our_message_id or '').strip()
        for message in response.json().get('messages') or []:
            snippet = message.get('snippet') or ''
            headers = {
                (h.get('name') or '').lower(): (h.get('value') or '')
                for h in (message.get('payload') or {}).get('headers') or []
            }
            kind = classify_bounce_headers(
                from_header=headers.get('from') or '',
                subject=headers.get('subject') or '',
                content_type=headers.get('content-type') or '',
                body_snippet=snippet,
            )
            if not kind:
                continue
            if headers_reference_message(
                in_reply_to=headers.get('in-reply-to') or '',
                references=headers.get('references') or '',
                body_snippet=snippet,
                our_message_id=our_mime,
            ):
                return kind
            # Bounce in same thread without explicit Message-ID reference
            if our_mime or thread_id:
                return kind
        return None
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc
