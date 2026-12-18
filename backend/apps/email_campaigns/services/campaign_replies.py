"""Unified Campaign Replies inbox (email sequences + LinkedIn sequences)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from html import escape
from typing import Any
from uuid import UUID

from django.core.cache import cache
from django.db.models import F, OuterRef, Prefetch, Q, Subquery
from django.utils import timezone
from django.utils.html import strip_tags

from apps.email_campaigns.models import (
    EmailReply,
    EmailSendLog,
    SendLogSource,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.email_campaigns.services.mailbox_send import send_via_mailbox
from apps.email_campaigns.services.reply_detection import _resolve_check_connection
from apps.linkedin_campaigns.models import (
    LinkedInMessageDirection,
    LinkedInMessageHistory,
    LinkedInSequenceEnrollment,
)


CHANNEL_EMAIL = 'email'
CHANNEL_LINKEDIN = 'linkedin'

_THREAD_RE = re.compile(
    r'^(email|linkedin):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$',
    re.I,
)


class CampaignReplyError(Exception):
    def __init__(self, message: str, *, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def parse_thread_id(thread_id: str) -> tuple[str, UUID]:
    raw = (thread_id or '').strip()
    match = _THREAD_RE.match(raw)
    if not match:
        raise CampaignReplyError('Invalid thread id', status=404)
    return match.group(1).lower(), UUID(match.group(2))


def make_thread_id(channel: str, enrollment_id) -> str:
    return f'{channel}:{enrollment_id}'


def _lead_payload(lead) -> dict[str, Any]:
    if not lead:
        return {
            'id': None,
            'email': '',
            'display_name': '',
            'first_name': '',
            'last_name': '',
            'company': '',
        }
    name = (
        (getattr(lead, 'display_name', None) or '')
        or ' '.join(
            p
            for p in (
                getattr(lead, 'first_name', None) or '',
                getattr(lead, 'last_name', None) or '',
            )
            if p
        ).strip()
        or (lead.email or '')
    )
    return {
        'id': str(lead.id),
        'email': lead.email or '',
        'display_name': name,
        'first_name': getattr(lead, 'first_name', '') or '',
        'last_name': getattr(lead, 'last_name', '') or '',
        'company': getattr(lead, 'company', '') or '',
    }


def _needs_attention(handled_at, last_inbound_at) -> bool:
    if last_inbound_at is None:
        return False
    if handled_at is None:
        return True
    return handled_at < last_inbound_at


def _preview_snippet(snippet: str = '', body_text: str = '', body_html: str = '') -> str:
    text = (snippet or body_text or strip_tags(body_html or '') or '').strip()
    return ' '.join(text.split())[:240]


def _email_snippet(reply: EmailReply | None) -> str:
    if not reply:
        return ''
    return _preview_snippet(reply.snippet, reply.body_text, reply.body_html)


def _latest_email_reply_qs():
    return EmailReply.objects.filter(
        sequence_enrollment_id=OuterRef('pk'),
    ).order_by(
        F('received_at').desc(nulls_last=True),
        F('detected_at').desc(nulls_last=True),
    )


def _triage_payload(t) -> dict[str, Any] | None:
    if t is None:
        return None
    return {
        'id': str(t.id),
        'intent': t.intent,
        'confidence': t.confidence,
        'summary': t.summary,
        'action': t.action,
        'draft': t.draft,
        'sent_body': t.sent_body,
        'error': t.error,
    }


def _latest_triage_by_enrollment(enrollment_ids) -> dict:
    """Reply-agent decision on the newest reply of each enrollment."""
    from apps.outbound.models import ReplyTriage

    if not enrollment_ids:
        return {}
    rows = ReplyTriage.objects.filter(
        reply__sequence_enrollment_id__in=list(enrollment_ids),
    ).order_by(
        F('reply__received_at').desc(nulls_last=True),
        '-created_at',
    ).values_list('reply__sequence_enrollment_id', 'id')
    first_ids: dict = {}
    for enr_id, triage_id in rows:
        first_ids.setdefault(enr_id, triage_id)
    by_id = ReplyTriage.objects.in_bulk(list(first_ids.values()))
    return {enr_id: by_id.get(tid) for enr_id, tid in first_ids.items()}


def _triage_by_reply(reply_ids) -> dict:
    from apps.outbound.models import ReplyTriage

    if not reply_ids:
        return {}
    return {
        str(t.reply_id): t
        for t in ReplyTriage.objects.filter(reply_id__in=list(reply_ids))
    }


@dataclass
class _ThreadRow:
    thread_id: str
    channel: str
    last_inbound_at: Any
    payload: dict[str, Any]


def list_campaign_reply_threads(
    workspace_id,
    *,
    channel: str = 'all',
    needs_attention: bool | None = None,
    search: str = '',
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    channel = (channel or 'all').strip().lower()
    search = (search or '').strip()
    try:
        limit = max(1, min(int(limit or 50), 100))
        offset = max(0, int(offset or 0))
    except (TypeError, ValueError) as exc:
        raise CampaignReplyError('Invalid limit or offset') from exc

    rows: list[_ThreadRow] = []

    if channel in ('all', CHANNEL_EMAIL):
        rows.extend(_list_email_threads(workspace_id, search=search))
    if channel in ('all', CHANNEL_LINKEDIN):
        rows.extend(_list_linkedin_threads(workspace_id, search=search))

    if needs_attention is True:
        rows = [r for r in rows if r.payload.get('needs_attention')]
    elif needs_attention is False:
        rows = [r for r in rows if not r.payload.get('needs_attention')]

    rows.sort(
        key=lambda r: r.last_inbound_at or timezone.now().replace(year=1970),
        reverse=True,
    )
    total = len(rows)
    page = rows[offset : offset + limit]
    return {
        'count': total,
        'limit': limit,
        'offset': offset,
        'results': [r.payload for r in page],
    }


def _list_email_threads(workspace_id, *, search: str) -> list[_ThreadRow]:
    latest_reply = _latest_email_reply_qs()
    qs = (
        SequenceEnrollment.objects.filter(
            sequence__workspace_id=workspace_id,
            replies__isnull=False,
        )
        .select_related('lead', 'sequence')
        .annotate(
            last_inbound_at=Subquery(latest_reply.values('received_at')[:1]),
            latest_snippet=Subquery(latest_reply.values('snippet')[:1]),
            latest_body_text=Subquery(latest_reply.values('body_text')[:1]),
            latest_body_html=Subquery(latest_reply.values('body_html')[:1]),
            latest_subject=Subquery(latest_reply.values('subject')[:1]),
        )
        .distinct()
    )
    if search:
        qs = qs.filter(
            Q(lead__email__icontains=search)
            | Q(lead__display_name__icontains=search)
            | Q(lead__first_name__icontains=search)
            | Q(lead__last_name__icontains=search)
            | Q(sequence__name__icontains=search)
        )

    out: list[_ThreadRow] = []
    enrollments = list(qs)
    triages = _latest_triage_by_enrollment([e.id for e in enrollments])
    for enr in enrollments:
        last_in = enr.last_inbound_at
        tid = make_thread_id(CHANNEL_EMAIL, enr.id)
        snippet = _preview_snippet(
            enr.latest_snippet or '',
            enr.latest_body_text or '',
            enr.latest_body_html or '',
        )
        payload = {
            'id': tid,
            'channel': CHANNEL_EMAIL,
            'enrollment_id': str(enr.id),
            'enrollment_status': enr.status,
            'sequence_id': str(enr.sequence_id),
            'sequence_name': enr.sequence.name if enr.sequence else '',
            'lead': _lead_payload(enr.lead),
            'subject': enr.latest_subject or '',
            'snippet': snippet,
            'last_inbound_at': last_in.isoformat() if last_in else None,
            'inbox_handled_at': (
                enr.inbox_handled_at.isoformat() if enr.inbox_handled_at else None
            ),
            'needs_attention': _needs_attention(enr.inbox_handled_at, last_in),
            'triage': _triage_payload(triages.get(enr.id)),
        }
        out.append(_ThreadRow(tid, CHANNEL_EMAIL, last_in, payload))
    return out


def _list_linkedin_threads(workspace_id, *, search: str) -> list[_ThreadRow]:
    latest_inbound = (
        LinkedInMessageHistory.objects.filter(
            enrollment_id=OuterRef('pk'),
            direction=LinkedInMessageDirection.INBOUND,
        )
        .order_by('-timestamp', '-created_at')
        .values('timestamp')[:1]
    )
    latest_text = (
        LinkedInMessageHistory.objects.filter(
            enrollment_id=OuterRef('pk'),
            direction=LinkedInMessageDirection.INBOUND,
        )
        .order_by('-timestamp', '-created_at')
        .values('message_text')[:1]
    )
    qs = (
        LinkedInSequenceEnrollment.objects.filter(
            sequence__workspace_id=workspace_id,
            message_histories__direction=LinkedInMessageDirection.INBOUND,
        )
        .select_related('lead', 'sequence')
        .annotate(
            last_inbound_at=Subquery(latest_inbound),
            latest_text=Subquery(latest_text),
        )
        .distinct()
    )
    if search:
        qs = qs.filter(
            Q(lead__email__icontains=search)
            | Q(lead__display_name__icontains=search)
            | Q(lead__first_name__icontains=search)
            | Q(lead__last_name__icontains=search)
            | Q(sequence__name__icontains=search)
        )

    out: list[_ThreadRow] = []
    for enr in qs:
        last_in = enr.last_inbound_at
        tid = make_thread_id(CHANNEL_LINKEDIN, enr.id)
        text = (enr.latest_text or '').strip()
        payload = {
            'id': tid,
            'channel': CHANNEL_LINKEDIN,
            'enrollment_id': str(enr.id),
            'enrollment_status': enr.status,
            'sequence_id': str(enr.sequence_id),
            'sequence_name': enr.sequence.name if enr.sequence else '',
            'lead': _lead_payload(enr.lead),
            'subject': '',
            'snippet': text[:240],
            'last_inbound_at': last_in.isoformat() if last_in else None,
            'inbox_handled_at': (
                enr.inbox_handled_at.isoformat() if enr.inbox_handled_at else None
            ),
            'needs_attention': _needs_attention(enr.inbox_handled_at, last_in),
        }
        out.append(_ThreadRow(tid, CHANNEL_LINKEDIN, last_in, payload))
    return out


_LINKEDIN_SYNC_COOLDOWN_SECONDS = 60
_LINKEDIN_SYNC_LIMIT = 25


def sync_linkedin_replies(workspace_id) -> dict[str, Any]:
    """
    Pull new LinkedIn replies for this workspace now, instead of waiting for
    the scheduled poll or a webhook. Throttled per workspace to protect the
    LinkedIn account's Unipile rate limits.
    """
    from apps.linkedin_campaigns.services.reply_detection import (
        process_linkedin_sequence_reply_checks,
    )

    if not cache.add(
        f'campaign-replies:linkedin-sync:{workspace_id}',
        1,
        timeout=_LINKEDIN_SYNC_COOLDOWN_SECONDS,
    ):
        return {'status': 'throttled', 'checked': 0, 'new_replies': 0}
    result = process_linkedin_sequence_reply_checks(
        limit=_LINKEDIN_SYNC_LIMIT,
        workspace_id=workspace_id,
    )
    return {
        'status': result.get('skipped') or 'synced',
        'checked': result.get('checked', 0),
        'new_replies': result.get('stopped', 0),
    }


def get_campaign_reply_thread(workspace_id, thread_id: str) -> dict[str, Any]:
    channel, enrollment_id = parse_thread_id(thread_id)
    if channel == CHANNEL_EMAIL:
        return _get_email_thread(workspace_id, enrollment_id)
    return _get_linkedin_thread(workspace_id, enrollment_id)


def _get_email_thread(workspace_id, enrollment_id: UUID) -> dict[str, Any]:
    enr = (
        SequenceEnrollment.objects.filter(
            id=enrollment_id,
            sequence__workspace_id=workspace_id,
        )
        .select_related('lead', 'sequence', 'sender_connection')
        .first()
    )
    if not enr:
        raise CampaignReplyError('Thread not found', status=404)

    logs = list(
        EmailSendLog.objects.filter(
            sequence_enrollment=enr,
            status=SendLogStatus.SENT,
        )
        .select_related('sequence_step')
        .prefetch_related(
            Prefetch(
                'replies',
                queryset=EmailReply.objects.order_by('received_at', 'detected_at'),
            )
        )
        .order_by('sent_at', 'created_at')
    )
    messages: list[dict[str, Any]] = []
    last_inbound_at = None
    for log in logs:
        if log.sent_at or log.source == SendLogSource.MANUAL_REPLY:
            step_subject = (
                log.sequence_step.subject if log.sequence_step_id else ''
            ) or ''
            is_manual = log.source == SendLogSource.MANUAL_REPLY
            messages.append(
                {
                    'id': f'out-{log.id}',
                    'direction': 'outbound',
                    'channel': CHANNEL_EMAIL,
                    'subject': step_subject,
                    'body_text': '',
                    'body_html': '',
                    'snippet': (
                        'Manual reply sent'
                        if is_manual
                        else (step_subject or 'Sequence email sent')
                    ),
                    'timestamp': (log.sent_at or log.created_at).isoformat()
                    if (log.sent_at or log.created_at)
                    else None,
                    'source': log.source or '',
                    'provider_message_id': log.provider_message_id or '',
                    'mime_message_id': log.mime_message_id or '',
                }
            )
        for reply in log.replies.all():
            ts = reply.received_at or reply.detected_at or reply.created_at
            if ts and (last_inbound_at is None or ts > last_inbound_at):
                last_inbound_at = ts
            messages.append(
                {
                    'id': str(reply.id),
                    'direction': 'inbound',
                    'channel': CHANNEL_EMAIL,
                    'subject': reply.subject or '',
                    'body_text': reply.body_text or '',
                    'body_html': reply.body_html or '',
                    'snippet': _email_snippet(reply),
                    'timestamp': ts.isoformat() if ts else None,
                    'from_email': reply.from_email or '',
                    'from_name': reply.from_name or '',
                    'provider_message_id': reply.provider_message_id or '',
                    'mime_message_id': reply.mime_message_id or '',
                }
            )

    # Inbound replies not attached to a sent log step (edge) — still include via enrollment.
    orphan_replies = EmailReply.objects.filter(sequence_enrollment=enr).exclude(
        send_log_id__in=[lg.id for lg in logs]
    )
    for reply in orphan_replies.order_by('received_at', 'detected_at'):
        ts = reply.received_at or reply.detected_at or reply.created_at
        if ts and (last_inbound_at is None or ts > last_inbound_at):
            last_inbound_at = ts
        messages.append(
            {
                'id': str(reply.id),
                'direction': 'inbound',
                'channel': CHANNEL_EMAIL,
                'subject': reply.subject or '',
                'body_text': reply.body_text or '',
                'body_html': reply.body_html or '',
                'snippet': _email_snippet(reply),
                'timestamp': ts.isoformat() if ts else None,
                'from_email': reply.from_email or '',
                'from_name': reply.from_name or '',
                'provider_message_id': reply.provider_message_id or '',
                'mime_message_id': reply.mime_message_id or '',
            }
        )

    messages.sort(key=lambda m: m.get('timestamp') or '')

    triage_map = _triage_by_reply(
        [m['id'] for m in messages if m.get('direction') == 'inbound']
    )
    latest_triage = None
    for m in messages:
        if m.get('direction') != 'inbound':
            continue
        t = triage_map.get(m.get('id'))
        m['triage'] = _triage_payload(t)
        if t is not None:
            latest_triage = t

    subject = ''
    for m in reversed(messages):
        if m.get('direction') == 'inbound' and m.get('subject'):
            subject = m['subject']
            break

    return {
        'id': make_thread_id(CHANNEL_EMAIL, enr.id),
        'channel': CHANNEL_EMAIL,
        'enrollment_id': str(enr.id),
        'enrollment_status': enr.status,
        'sequence_id': str(enr.sequence_id),
        'sequence_name': enr.sequence.name if enr.sequence else '',
        'lead': _lead_payload(enr.lead),
        'subject': subject,
        'last_inbound_at': last_inbound_at.isoformat() if last_inbound_at else None,
        'inbox_handled_at': (
            enr.inbox_handled_at.isoformat() if enr.inbox_handled_at else None
        ),
        'needs_attention': _needs_attention(enr.inbox_handled_at, last_inbound_at),
        'triage': _triage_payload(latest_triage),
        'messages': messages,
    }


def _get_linkedin_thread(workspace_id, enrollment_id: UUID) -> dict[str, Any]:
    enr = (
        LinkedInSequenceEnrollment.objects.filter(
            id=enrollment_id,
            sequence__workspace_id=workspace_id,
        )
        .select_related('lead', 'sequence', 'sender_connection')
        .first()
    )
    if not enr:
        raise CampaignReplyError('Thread not found', status=404)

    hist = list(
        LinkedInMessageHistory.objects.filter(enrollment=enr).order_by(
            'timestamp', 'created_at'
        )
    )
    if not hist:
        # Fallback: any history for this lead+sequence
        hist = list(
            LinkedInMessageHistory.objects.filter(
                workspace_id=workspace_id,
                sequence_id=enr.sequence_id,
                lead_id=enr.lead_id,
            ).order_by('timestamp', 'created_at')
        )

    last_inbound_at = None
    messages = []
    for row in hist:
        if row.direction == LinkedInMessageDirection.INBOUND:
            if row.timestamp and (
                last_inbound_at is None or row.timestamp > last_inbound_at
            ):
                last_inbound_at = row.timestamp
        messages.append(
            {
                'id': str(row.id),
                'direction': row.direction,
                'channel': CHANNEL_LINKEDIN,
                'subject': '',
                'body_text': row.message_text or '',
                'body_html': '',
                'snippet': (row.message_text or '')[:240],
                'timestamp': row.timestamp.isoformat() if row.timestamp else None,
                'action_type': row.action_type or '',
                'unipile_chat_id': row.unipile_chat_id or '',
                'unipile_message_id': row.unipile_message_id or '',
            }
        )

    return {
        'id': make_thread_id(CHANNEL_LINKEDIN, enr.id),
        'channel': CHANNEL_LINKEDIN,
        'enrollment_id': str(enr.id),
        'enrollment_status': enr.status,
        'sequence_id': str(enr.sequence_id),
        'sequence_name': enr.sequence.name if enr.sequence else '',
        'lead': _lead_payload(enr.lead),
        'subject': '',
        'last_inbound_at': last_inbound_at.isoformat() if last_inbound_at else None,
        'inbox_handled_at': (
            enr.inbox_handled_at.isoformat() if enr.inbox_handled_at else None
        ),
        'needs_attention': _needs_attention(enr.inbox_handled_at, last_inbound_at),
        'messages': messages,
    }


def mark_campaign_reply_handled(workspace_id, thread_id: str) -> dict[str, Any]:
    channel, enrollment_id = parse_thread_id(thread_id)
    now = timezone.now()
    if channel == CHANNEL_EMAIL:
        enr = SequenceEnrollment.objects.filter(
            id=enrollment_id,
            sequence__workspace_id=workspace_id,
        ).first()
        if not enr:
            raise CampaignReplyError('Thread not found', status=404)
        enr.inbox_handled_at = now
        enr.save(update_fields=['inbox_handled_at'])
    else:
        enr = LinkedInSequenceEnrollment.objects.filter(
            id=enrollment_id,
            sequence__workspace_id=workspace_id,
        ).first()
        if not enr:
            raise CampaignReplyError('Thread not found', status=404)
        enr.inbox_handled_at = now
        enr.save(update_fields=['inbox_handled_at'])
    return get_campaign_reply_thread(workspace_id, thread_id)


def reply_to_campaign_thread(workspace_id, thread_id: str, body: str) -> dict[str, Any]:
    text = (body or '').strip()
    if not text:
        raise CampaignReplyError('body is required')
    channel, enrollment_id = parse_thread_id(thread_id)
    if channel == CHANNEL_EMAIL:
        _send_email_manual_reply(workspace_id, enrollment_id, text)
    else:
        _send_linkedin_manual_reply(workspace_id, enrollment_id, text)
    # Keep needs-attention until the user explicitly marks handled, so the
    # thread stays visible in the Replies list after sending a reply.
    return get_campaign_reply_thread(workspace_id, thread_id)


def _normalize_mime_id(value: str) -> str:
    mid = (value or '').strip()
    if not mid:
        return ''
    if mid[0] != '<':
        mid = f'<{mid}>'
    if mid[-1] != '>':
        mid = f'{mid}>'
    return mid


def _send_email_manual_reply(workspace_id, enrollment_id: UUID, body: str) -> None:
    enr = (
        SequenceEnrollment.objects.filter(
            id=enrollment_id,
            sequence__workspace_id=workspace_id,
        )
        .select_related('lead', 'sequence', 'sender_connection')
        .first()
    )
    if not enr:
        raise CampaignReplyError('Thread not found', status=404)

    lead = enr.lead
    to_email = (lead.email if lead else '') or ''
    if not to_email.strip():
        raise CampaignReplyError('Lead has no email address')

    last_log = (
        EmailSendLog.objects.filter(
            sequence_enrollment=enr,
            status=SendLogStatus.SENT,
        )
        .select_related('mailbox_connection')
        .order_by('-sent_at', '-created_at')
        .first()
    )
    connection = _resolve_check_connection(enr, last_log)
    if not connection:
        raise CampaignReplyError('No connected mailbox available for this thread')

    last_reply = (
        EmailReply.objects.filter(sequence_enrollment=enr)
        .order_by('-received_at', '-detected_at')
        .first()
    )
    reply_to_mime = _normalize_mime_id(
        (last_reply.mime_message_id if last_reply else '')
        or (last_log.mime_message_id if last_log else '')
    )
    refs = reply_to_mime
    if last_log and last_log.mime_message_id:
        orig = _normalize_mime_id(last_log.mime_message_id)
        if orig and orig != reply_to_mime:
            refs = f'{orig} {reply_to_mime}'.strip()

    subject_base = (last_reply.subject if last_reply else '') or 'Your message'
    subject = subject_base if subject_base.lower().startswith('re:') else f'Re: {subject_base}'

    html = f'<div style="white-space:pre-wrap;font-family:sans-serif;">{escape(body)}</div>'
    extra_headers = {}
    if reply_to_mime:
        extra_headers['In-Reply-To'] = reply_to_mime
        extra_headers['References'] = refs

    result = send_via_mailbox(
        connection,
        to=to_email.strip(),
        subject=subject,
        html=html,
        text=body,
        extra_headers=extra_headers or None,
        conversation=last_reply is not None,
    )
    if not result.success:
        raise CampaignReplyError(result.error or 'Mailbox send failed')

    EmailSendLog.objects.create(
        workspace_id=workspace_id,
        lead=lead,
        recipient_email=to_email.strip().lower(),
        sequence_enrollment=enr,
        sequence_step=None,
        mailbox_connection=connection,
        source=SendLogSource.MANUAL_REPLY,
        status=SendLogStatus.SENT,
        provider_message_id=result.provider_message_id or '',
        provider_thread_id=result.provider_thread_id or (
            last_log.provider_thread_id if last_log else ''
        ),
        mime_message_id=result.mime_message_id or '',
        sent_at=timezone.now(),
    )


def _send_linkedin_manual_reply(workspace_id, enrollment_id: UUID, body: str) -> None:
    from apps.linkedin_campaigns.api.views import _existing_chat_id_for_lead
    from apps.linkedin_campaigns.services.send_orchestrator import (
        extract_linkedin_slug,
        is_connected_from_profile,
        render_linkedin_content,
    )
    from apps.linkedin_campaigns.services.sender_pool import resolve_sequence_connection
    from apps.linkedin_campaigns.services.unipile_client import Unipile

    enr = (
        LinkedInSequenceEnrollment.objects.filter(
            id=enrollment_id,
            sequence__workspace_id=workspace_id,
        )
        .select_related('lead', 'sequence', 'sender_connection')
        .first()
    )
    if not enr:
        raise CampaignReplyError('Thread not found', status=404)

    sequence = enr.sequence
    lead = enr.lead
    connection = enr.sender_connection or resolve_sequence_connection(sequence)
    if not connection or not connection.unipile_account_id:
        raise CampaignReplyError('No connected LinkedIn account available')

    existing_chat_id = _existing_chat_id_for_lead(sequence, lead, enr)
    client = Unipile()
    try:
        sender_name = connection.label or connection.linkedin_username or ''
        rendered_text = render_linkedin_content(body, lead, sender_name=sender_name)

        if existing_chat_id:
            sent = client.send_message(existing_chat_id, rendered_text)
            chat_id = existing_chat_id
            msg_id = sent.get('message_id') or sent.get('id') or ''
        else:
            slug = extract_linkedin_slug(lead.linkedin_url or '')
            profile = client.get_profile(connection.unipile_account_id, slug)
            provider_id = profile.get('provider_id')
            if not provider_id:
                raise CampaignReplyError('Could not resolve LinkedIn recipient profile')
            if not is_connected_from_profile(profile):
                raise CampaignReplyError(
                    'This lead is not a 1st-degree connection yet, so a direct '
                    'message cannot be sent.'
                )
            chat = client.start_chat(
                connection.unipile_account_id, [provider_id], rendered_text
            )
            chat_id = chat.get('chat_id') or chat.get('id') or ''
            msg_id = chat.get('message_id') or ''

        LinkedInMessageHistory.objects.create(
            workspace_id=workspace_id,
            lead=lead,
            sequence=sequence,
            enrollment=enr,
            sender_connection=connection,
            direction=LinkedInMessageDirection.OUTBOUND,
            action_type='direct_message',
            message_text=rendered_text,
            unipile_message_id=msg_id,
            unipile_chat_id=chat_id,
            timestamp=timezone.now(),
        )
    except CampaignReplyError:
        raise
    except Exception as exc:
        raise CampaignReplyError(str(exc) or 'LinkedIn send failed') from exc
