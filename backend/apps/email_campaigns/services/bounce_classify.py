"""Shared bounce classification helpers for IMAP / Gmail / Outlook."""

from __future__ import annotations

import re
from email.utils import parseaddr

_BOUNCE_FROM_RE = re.compile(
    r'(mailer[\-_]?daemon|postmaster|mail[\-_]?daemon|noreply.*bounce|'
    r'bounce@|mailer@)',
    re.I,
)
_BOUNCE_SUBJECT_RE = re.compile(
    r'(undeliverable|undelivered|delivery\s+status\s+notification|'
    r'mail\s+delivery\s+failed|returned\s+mail|failure\s+notice|'
    r'delivery\s+failure|could\s+not\s+be\s+delivered|'
    r'delivery\s+has\s+failed|non[\-\s]?delivery)',
    re.I,
)
_SOFT_RE = re.compile(
    r'(mailbox\s+full|over\s+quota|try\s+again\s+later|'
    r'temporarily\s+(deferred|unavailable)|out\s+of\s+storage|'
    r'4\.\d\.\d|try\s+later)',
    re.I,
)
_HARD_RE = re.compile(
    r'(user\s+unknown|does\s+not\s+exist|no\s+such\s+user|'
    r'invalid\s+recipient|recipient\s+rejected|address\s+rejected|'
    r'mailbox\s+(unavailable|not\s+found)|5\.\d\.\d|\b550\b|\b551\b|\b553\b)',
    re.I,
)


def classify_bounce_headers(
    *,
    from_header: str = '',
    subject: str = '',
    content_type: str = '',
    body_snippet: str = '',
) -> str | None:
    """
    Return 'hard', 'soft', or None if not a bounce.
    Defaults to hard when bounce is clear but soft/hard is ambiguous.
    """
    _, from_addr = parseaddr(from_header or '')
    from_l = (from_addr or from_header or '').lower()
    subject_l = (subject or '').lower()
    ctype = (content_type or '').lower()
    snippet = (body_snippet or '').lower()
    blob = f'{from_l}\n{subject_l}\n{snippet}'

    looks_bounce = False
    if 'report-type=delivery-status' in ctype or 'multipart/report' in ctype:
        looks_bounce = True
    if _BOUNCE_FROM_RE.search(from_l):
        looks_bounce = True
    if _BOUNCE_SUBJECT_RE.search(subject_l):
        looks_bounce = True

    if not looks_bounce:
        return None

    if _SOFT_RE.search(blob) and not _HARD_RE.search(blob):
        return 'soft'
    if _HARD_RE.search(blob):
        return 'hard'
    return 'hard'


def headers_reference_message(
    *,
    in_reply_to: str = '',
    references: str = '',
    body_snippet: str = '',
    our_message_id: str,
) -> bool:
    bare = (our_message_id or '').strip().strip('<>').lower()
    if not bare:
        return False
    hay = f'{in_reply_to}\n{references}\n{body_snippet}'.lower()
    return bare in hay
