"""Microsoft Graph send + reply inspection adapters."""

import logging
import uuid

import requests

from apps.email_campaigns.services.token_refresh import TransientProviderError

GRAPH_MESSAGES_URL = 'https://graph.microsoft.com/v1.0/me/messages'
GRAPH_SEND_URL = 'https://graph.microsoft.com/v1.0/me/messages/{message_id}/send'
# PR_LIST_UNSUBSCRIBE — Graph cannot set List-Unsubscribe via internetMessageHeaders
# (names must start with x-/X-). Use this extended property instead.
GRAPH_LIST_UNSUBSCRIBE_PROP = 'String 0x1045'
logger = logging.getLogger(__name__)


def _graph_error_summary(response) -> str:
    try:
        err = (response.json() or {}).get('error') or {}
        code = err.get('code') or ''
        message = err.get('message') or ''
        if code or message:
            return f'{code}: {message}'.strip(': ')
    except Exception:
        pass
    return (getattr(response, 'text', '') or '')[:500]


def _outlook_create_extras(extra_headers: dict | None) -> dict:
    """
    Map campaign headers into Graph-safe create-message fields.

    Graph rejects internetMessageHeaders unless the name starts with x-/X-.
    List-Unsubscribe goes on singleValueExtendedProperties (0x1045).
    List-Unsubscribe-Post is not supported via JSON create; HTML footer remains.
    """
    extras: dict = {}
    if not extra_headers:
        return extras

    x_headers = []
    list_unsub = ''
    for key, value in extra_headers.items():
        name = str(key or '').strip()
        val = str(value or '').strip()
        if not name or not val:
            continue
        lower = name.lower()
        if lower == 'list-unsubscribe':
            list_unsub = val
            continue
        if lower == 'list-unsubscribe-post':
            continue
        if name.lower().startswith('x-'):
            x_headers.append({'name': name, 'value': val})

    if x_headers:
        extras['internetMessageHeaders'] = x_headers
    if list_unsub:
        extras['singleValueExtendedProperties'] = [
            {'id': GRAPH_LIST_UNSUBSCRIBE_PROP, 'value': list_unsub},
        ]
    return extras


def send_outlook_message(
    access_token: str,
    *,
    to_email: str,
    subject: str,
    html: str,
    text: str | None = None,
    mime_message_id: str | None = None,
    extra_headers: dict | None = None,
) -> dict:
    """
    Create then send so we get conversationId + internetMessageId.
    Returns {provider_message_id, provider_thread_id, mime_message_id}.
    """
    body_content = html or text or ''
    content_type = 'HTML' if html else 'Text'
    # Graph assigns internetMessageId on create; setting it on POST often returns 400.
    mid = mime_message_id or f'<{uuid.uuid4()}@pana.space>'
    payload_base = {
        'subject': subject,
        'body': {
            'contentType': content_type,
            'content': body_content,
        },
        'toRecipients': [
            {'emailAddress': {'address': to_email}},
        ],
    }
    create_extras = _outlook_create_extras(extra_headers)
    auth_headers = {
        'Authorization': f'Bearer {access_token}',
        'Content-Type': 'application/json',
    }
    try:
        create = None
        # Prefer Graph-safe extras first; on any 400, retry bare message.
        attempts = [True, False] if create_extras else [False]
        for include_extras in attempts:
            payload = dict(payload_base)
            if include_extras and create_extras:
                payload.update(create_extras)

            create = requests.post(
                GRAPH_MESSAGES_URL,
                headers=auth_headers,
                json=payload,
                timeout=60,
            )
            if create.status_code == 401:
                raise ValueError('Outlook authorization expired')
            if create.status_code >= 500 or create.status_code == 429:
                raise TransientProviderError(_graph_error_summary(create) or create.text)
            if create.status_code == 400 and include_extras and create_extras:
                logger.warning(
                    'Outlook create-message 400 with extras for %s (%s); '
                    'retrying without custom headers/properties',
                    to_email,
                    _graph_error_summary(create),
                )
                continue
            if create.status_code >= 400:
                summary = _graph_error_summary(create)
                logger.error(
                    'Outlook create-message failed for %s: %s',
                    to_email,
                    summary,
                )
                raise TransientProviderError(
                    f'Outlook create-message failed: {summary or create.status_code}'
                )
            break

        if create is None or create.status_code >= 400:
            raise TransientProviderError('Outlook create-message failed')
        created = create.json()
        message_id = created.get('id') or ''
        conversation_id = created.get('conversationId') or ''
        internet_id = created.get('internetMessageId') or mid

        if message_id:
            send = requests.post(
                GRAPH_SEND_URL.format(message_id=message_id),
                headers={'Authorization': f'Bearer {access_token}'},
                timeout=60,
            )
            if send.status_code == 401:
                raise ValueError('Outlook authorization expired')
            if send.status_code >= 500 or send.status_code == 429:
                raise TransientProviderError(_graph_error_summary(send) or send.text)
            if send.status_code not in (200, 202):
                summary = _graph_error_summary(send)
                raise TransientProviderError(
                    f'Outlook send failed: {summary or send.status_code}'
                )

        return {
            'provider_message_id': message_id,
            'provider_thread_id': conversation_id,
            'mime_message_id': internet_id,
        }
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc


def _normalize_mime_bare(value: str) -> str:
    return (value or '').strip().strip('<>').lower()


def find_outlook_reply(
    access_token: str,
    *,
    conversation_id: str,
    our_provider_message_id: str = '',
    our_mime_message_id: str = '',
    lead_email: str = '',
    related_mime_message_ids=None,
    exclude_provider_message_ids=None,
    exclude_mime_message_ids=None,
) -> dict | None:
    if not conversation_id:
        return None
    conv = conversation_id.replace("'", "''")
    try:
        response = requests.get(
            GRAPH_MESSAGES_URL,
            headers={'Authorization': f'Bearer {access_token}'},
            params={
                '$filter': f"conversationId eq '{conv}'",
                '$select': (
                    'id,from,internetMessageHeaders,internetMessageId,'
                    'subject,bodyPreview,body,receivedDateTime'
                ),
                '$top': 50,
            },
            timeout=45,
        )
        if response.status_code == 401:
            raise ValueError('Outlook authorization expired')
        if response.status_code >= 500 or response.status_code == 429:
            raise TransientProviderError(response.text)
        if not response.ok:
            return None

        lead = (lead_email or '').strip().lower()
        our_provider = (our_provider_message_id or '').strip()
        related_bares = {
            _normalize_mime_bare(m)
            for m in (
                list(related_mime_message_ids or [])
                + ([our_mime_message_id] if our_mime_message_id else [])
            )
            if m
        }
        related_bares.discard('')
        skip_providers = {
            (p or '').strip() for p in (exclude_provider_message_ids or []) if p
        }
        if our_provider:
            skip_providers.add(our_provider)
        skip_mimes = {
            _normalize_mime_bare(m) for m in (exclude_mime_message_ids or []) if m
        }
        skip_mimes.discard('')

        for message in response.json().get('value') or []:
            msg_id = message.get('id') or ''
            if msg_id and msg_id in skip_providers:
                continue
            frm = (
                ((message.get('from') or {}).get('emailAddress') or {}).get('address') or ''
            ).strip()
            frm_lower = frm.lower()
            from_name = (
                ((message.get('from') or {}).get('emailAddress') or {}).get('name') or ''
            ).strip()
            headers = {
                (h.get('name') or '').lower(): (h.get('value') or '')
                for h in message.get('internetMessageHeaders') or []
            }
            mime_id = (
                message.get('internetMessageId')
                or headers.get('message-id')
                or ''
            )
            if _normalize_mime_bare(mime_id) in skip_mimes:
                continue
            # Only In-Reply-To / References — never the message's own Message-ID
            # (Sent Items copies share our MIME id and caused false "replied").
            in_reply_blob = ' '.join(
                [
                    headers.get('in-reply-to') or '',
                    headers.get('references') or '',
                ]
            ).lower()
            from_lead = bool(lead and frm_lower == lead)
            threaded = any(bare in in_reply_blob for bare in related_bares)
            if not from_lead or not threaded:
                continue
            if _outlook_is_auto_reply(headers, message.get('subject') or ''):
                continue

            body = message.get('body') or {}
            body_content = body.get('content') or ''
            body_type = (body.get('contentType') or '').lower()
            body_html = body_content if body_type == 'html' else ''
            body_text = body_content if body_type != 'html' else ''
            return {
                'provider_message_id': msg_id,
                'mime_message_id': mime_id,
                'from_email': frm,
                'from_name': from_name,
                'subject': message.get('subject') or '',
                'snippet': (message.get('bodyPreview') or '').strip(),
                'body_text': body_text.strip(),
                'body_html': body_html.strip(),
                'received_at': message.get('receivedDateTime') or None,
            }
        return None
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc


def _outlook_is_auto_reply(headers: dict, subject: str) -> bool:
    auto = (headers.get('auto-submitted') or '').strip().lower()
    if auto and auto not in {'no'}:
        return True
    precedence = (headers.get('precedence') or '').strip().lower()
    if precedence in {'bulk', 'junk', 'auto_reply', 'list'}:
        return True
    subj = (subject or '').lower()
    return any(
        token in subj
        for token in (
            'out of office',
            'automatic reply',
            'auto-reply',
            'autoreply',
        )
    )


def outlook_conversation_has_reply(
    access_token: str,
    *,
    conversation_id: str,
    our_message_id: str,
    lead_email: str,
    our_mime_message_id: str = '',
) -> bool:
    return (
        find_outlook_reply(
            access_token,
            conversation_id=conversation_id,
            our_provider_message_id=our_message_id,
            our_mime_message_id=our_mime_message_id,
            lead_email=lead_email,
        )
        is not None
    )


def outlook_conversation_has_bounce(
    access_token: str,
    *,
    conversation_id: str,
    our_message_id: str,
    mime_message_id: str = '',
) -> str | None:
    from apps.email_campaigns.services.bounce_classify import (
        classify_bounce_headers,
        headers_reference_message,
    )

    if not conversation_id:
        return None
    conv = conversation_id.replace("'", "''")
    try:
        response = requests.get(
            GRAPH_MESSAGES_URL,
            headers={'Authorization': f'Bearer {access_token}'},
            params={
                '$filter': f"conversationId eq '{conv}'",
                '$select': 'id,from,internetMessageHeaders,internetMessageId,subject,bodyPreview',
                '$top': 25,
            },
            timeout=30,
        )
        if response.status_code == 401:
            raise ValueError('Outlook authorization expired')
        if response.status_code >= 500 or response.status_code == 429:
            raise TransientProviderError(response.text)
        if not response.ok:
            return None

        our_mime = (mime_message_id or our_message_id or '').strip()
        for message in response.json().get('value') or []:
            if message.get('id') == our_message_id:
                continue
            frm = (
                ((message.get('from') or {}).get('emailAddress') or {}).get('address') or ''
            )
            headers = {
                (h.get('name') or '').lower(): (h.get('value') or '')
                for h in message.get('internetMessageHeaders') or []
            }
            snippet = message.get('bodyPreview') or ''
            kind = classify_bounce_headers(
                from_header=frm,
                subject=message.get('subject') or '',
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
            return kind
        return None
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc
