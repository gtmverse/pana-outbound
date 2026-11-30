"""
Send Popl-style “connection” follow-up emails via the workspace mailbox.
Primary recipient: lead. Optional CC is not yet supported on mailbox adapters;
Reply-To metadata is recorded for future adapter support.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from django.conf import settings

from apps.users.services.lead_capture import DEFAULT_LEAD_CAPTURE, merge_lead_capture_config

# Merge tags: {{var_name}} (and legacy {var_name})
_VAR_DOUBLE = re.compile(r"\{\{\s*(\w+)\s*\}\}")
_VAR_SINGLE = re.compile(r"(?<!\{)\{(\w+)\}(?!\})")


def merge_template_placeholders(text: str, ctx: Dict[str, Any]) -> str:
    if not text:
        return text

    def repl_double(m: re.Match) -> str:
        key = m.group(1)
        v = ctx.get(key)
        return "" if v is None else str(v)

    def repl_single(m: re.Match) -> str:
        key = m.group(1)
        v = ctx.get(key)
        return "" if v is None else str(v)

    out = _VAR_DOUBLE.sub(repl_double, text)
    out = _VAR_SINGLE.sub(repl_single, out)
    return out


def _parse_email_list(raw: Optional[str]) -> List[str]:
    if not raw or not str(raw).strip():
        return []
    parts = re.split(r"[,;\s]+", str(raw).strip())
    return [p.strip() for p in parts if p.strip()]


def public_card_url(card) -> str:
    """Public `/bc/...` link: prefer short slug when set; share origin first."""
    workspace = getattr(card, "workspace", None)
    if workspace is not None:
        from apps.workspaces.services.public_origin import get_workspace_public_origin

        base = get_workspace_public_origin(workspace).rstrip("/")
    else:
        from apps.qr.utils import get_public_share_base_url

        base = get_public_share_base_url().rstrip("/")
    slug = getattr(card, "public_slug", None)
    if slug:
        return f"{base}/bc/{slug}"
    return f"{base}/bc/{card.id}"


def _public_card_url_for_card(card) -> str:
    return public_card_url(card)


def build_merge_context_for_lead(lead) -> Dict[str, Any]:
    from apps.leads.models import Lead

    if not isinstance(lead, Lead):
        return {}

    card = getattr(lead, "business_card", None)
    if card is None:
        return {}

    user = getattr(card, "user", None)
    member_name = (getattr(card, "full_name", None) or "").strip()
    if not member_name and user is not None:
        member_name = (getattr(user, "name", None) or "").strip()
    member_email = (getattr(card, "work_email", None) or "").strip()
    if not member_email and user is not None:
        member_email = (getattr(user, "email", None) or "").strip()

    fn = (lead.first_name or "").strip()
    ln = (lead.last_name or "").strip()
    full = (lead.display_name or f"{fn} {ln}".strip() or (lead.email or "")).strip()

    return {
        "lead_first_name": fn or full.split()[0] if full else "",
        "lead_last_name": ln,
        "lead_full_name": full,
        "lead_email": (lead.email or "").strip(),
        "member_name": member_name,
        "member_email": member_email,
        "company_name": (getattr(card, "company_name", None) or "").strip(),
        "card_url": _public_card_url_for_card(card),
    }


def build_sample_merge_context(
    *,
    member_name: Optional[str] = None,
    member_email: Optional[str] = None,
    card_url: Optional[str] = None,
    company_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Test / preview: real member + card URL; neutral labels for lead (no fake inboxes)."""
    from apps.qr.utils import get_public_share_base_url, origin_for_public_host

    share_configured = bool(
        (getattr(settings, "SHARE_DOMAIN", None) or "").strip()
        or (getattr(settings, "PUBLIC_BASE_DOMAIN", None) or "").strip()
    )
    if share_configured:
        base = get_public_share_base_url()
    else:
        base = ""
    if not base:
        base = origin_for_public_host(
            getattr(settings, "APP_DOMAIN", None) or "http://localhost:3000"
        )
    return {
        "lead_first_name": "Visitor",
        "lead_last_name": "",
        "lead_full_name": "Visitor",
        "lead_email": "Visitor's email",
        "member_name": (member_name or "").strip() or "—",
        "member_email": (member_email or "").strip() or "—",
        "company_name": (company_name or "").strip() or "—",
        "card_url": (card_url or "").strip() or f"{base.rstrip('/')}/bc/",
    }


def _resolve_workspace_for_lead(lead):
    card = getattr(lead, "business_card", None)
    if card is not None and getattr(card, "workspace_id", None):
        return getattr(card, "workspace", None) or card.workspace_id
    if getattr(lead, "workspace_id", None):
        return getattr(lead, "workspace", None) or lead.workspace_id
    return None


def send_connection_follow_up_for_lead(lead_id) -> Tuple[bool, Optional[str]]:
    """
    Load lead + merged config; send one email to the lead if enabled and not already sent.
    Returns (ok, error_message). Uses workspace mailbox — never Resend.
    """
    from django.utils import timezone

    from apps.email_campaigns.models import SendLogSource
    from apps.emails.services.customer_delivery import send_customer_platform_email
    from apps.leads.models import Lead

    lead = (
        Lead.objects.select_related(
            "business_card__template",
            "business_card__user",
            "business_card__workspace",
        )
        .filter(pk=lead_id)
        .first()
    )
    if not lead:
        return True, None

    if getattr(lead, "connection_follow_up_sent_at", None):
        return True, None

    card = lead.business_card
    if not card:
        return True, None

    merged = merge_lead_capture_config(card.template, card)
    if not merged.get("connection_follow_up_enabled"):
        return True, None

    to_email = (lead.email or "").strip()
    if not to_email:
        return True, None

    workspace = _resolve_workspace_for_lead(lead)
    if not workspace:
        return False, "No workspace found for connection follow-up email"

    ctx = build_merge_context_for_lead(lead)
    subject_t = merged.get("connection_follow_up_subject") or DEFAULT_LEAD_CAPTURE.get(
        "connection_follow_up_subject", ""
    )
    body_t = merged.get("connection_follow_up_body") or DEFAULT_LEAD_CAPTURE.get(
        "connection_follow_up_body", ""
    )
    subject = merge_template_placeholders(subject_t, ctx)
    body_plain = merge_template_placeholders(body_t, ctx)

    member_email = (ctx.get("member_email") or "").strip()

    result = send_customer_platform_email(
        workspace,
        'connection_follow_up_custom',
        to_email,
        {
            'subject': subject,
            'body_plain': body_plain,
            'member_name': ctx.get('member_name') or '',
            'company_name': ctx.get('company_name') or '',
        },
        subject=subject,
        source=SendLogSource.CONNECTION_FOLLOW_UP,
        lead=lead,
        reply_to=member_email or None,
    )
    if result.get('error'):
        return False, result['error']

    lead.connection_follow_up_sent_at = timezone.now()
    lead.save(update_fields=["connection_follow_up_sent_at"])
    return True, None


def send_connection_follow_up_test(
    to_email: str,
    lead_capture_config: Dict[str, Any],
    *,
    workspace=None,
    member_name: Optional[str] = None,
    member_email: Optional[str] = None,
    card_url: Optional[str] = None,
    company_name: Optional[str] = None,
) -> Tuple[bool, Optional[str]]:
    """Send a test merge to `to_email` via the workspace mailbox."""
    from apps.email_campaigns.models import SendLogSource
    from apps.emails.services.customer_delivery import send_customer_platform_email

    if workspace is None:
        return False, "Workspace is required to send a mailbox test email"

    merged = dict(DEFAULT_LEAD_CAPTURE)
    merged.update(lead_capture_config if isinstance(lead_capture_config, dict) else {})

    ctx = build_sample_merge_context(
        member_name=member_name,
        member_email=member_email,
        card_url=card_url,
        company_name=company_name,
    )
    subject_t = merged.get("connection_follow_up_subject") or DEFAULT_LEAD_CAPTURE.get(
        "connection_follow_up_subject", ""
    )
    body_t = merged.get("connection_follow_up_body") or DEFAULT_LEAD_CAPTURE.get(
        "connection_follow_up_body", ""
    )
    subject = merge_template_placeholders(subject_t, ctx)
    body_plain = merge_template_placeholders(body_t, ctx)

    me = (ctx.get("member_email") or "").strip()

    result = send_customer_platform_email(
        workspace,
        'connection_follow_up_custom',
        to_email,
        {
            'subject': subject,
            'body_plain': body_plain,
            'member_name': ctx.get('member_name') or '',
            'company_name': ctx.get('company_name') or '',
        },
        subject=f'[Test] {subject}',
        source=SendLogSource.CONNECTION_FOLLOW_UP,
        reply_to=me or None,
    )
    if result.get('error'):
        return False, result['error']
    return True, None
