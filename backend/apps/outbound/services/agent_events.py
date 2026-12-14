"""The outbound team's activity log.

Five agents split the work: Atlas (strategy), Scout (research), Quill (copy),
Relay (sending) and Echo (replies). Every notable step is recorded as an
AgentEvent so the home screen can show and page through the history.

log() never raises: a failed log write must not break sending or triage.
"""

from __future__ import annotations

import logging

from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

ATLAS, SCOUT, QUILL, RELAY, ECHO = "atlas", "scout", "quill", "relay", "echo"


def log(workspace_id, agent: str, kind: str, text: str, *, campaign=None, lead=None, at=None, ref: str = ""):
    """Record one agent event. With `ref`, the same (kind, ref) is only stored once."""
    from apps.outbound.models import AgentEvent

    try:
        with transaction.atomic():
            if ref and AgentEvent.objects.filter(workspace_id=workspace_id, kind=kind, ref=ref).exists():
                return None
            return AgentEvent.objects.create(
                workspace_id=workspace_id,
                agent=agent,
                kind=kind,
                text=(text or "")[:500],
                campaign_id=getattr(campaign, "pk", campaign),
                lead_id=getattr(lead, "pk", lead),
                ref=(ref or "")[:80],
                created_at=at or timezone.now(),
            )
    except Exception:
        logger.exception("Could not record agent event %s/%s", agent, kind)
        return None


# ----------------------------------------------------------------- wording


def lead_name(lead, preview: dict | None = None, fallback: str = "") -> str:
    preview = preview or {}
    if lead is not None:
        name = (getattr(lead, "display_name", "") or "").strip() or " ".join(
            x for x in (getattr(lead, "first_name", ""), getattr(lead, "last_name", "")) if x
        ).strip()
        if name:
            return name
        if getattr(lead, "email", ""):
            return lead.email
    return preview.get("name") or preview.get("first_name") or fallback or "a prospect"


def lead_company(lead, preview: dict | None = None) -> str:
    return ((getattr(lead, "company", "") if lead is not None else "") or (preview or {}).get("company") or "").strip()


def lead_title(lead, preview: dict | None = None) -> str:
    return ((getattr(lead, "job_title", "") if lead is not None else "") or (preview or {}).get("title") or "").strip()


def found_text(cl) -> str:
    detail = ", ".join(x for x in (lead_title(cl.lead, cl.preview), lead_company(cl.lead, cl.preview)) if x)
    return f"Found {lead_name(cl.lead, cl.preview)}" + (f" ({detail})" if detail else "") + f' for "{cl.campaign.name}"'


def locked_text(cl) -> str:
    detail = ", ".join(x for x in (lead_title(cl.lead, cl.preview), lead_company(cl.lead, cl.preview)) if x)
    return (
        f"{lead_name(cl.lead, cl.preview)}" + (f" ({detail})" if detail else "")
        + f' is locked for "{cl.campaign.name}": waiting for Apollo to unlock'
    )


def at_company(cl) -> str:
    company = lead_company(cl.lead, cl.preview)
    return f" at {company}" if company else ""


def sequence_text(campaign, steps: int) -> str:
    return f'Wrote a {steps}-step email sequence for "{campaign.name}"'


def opened_text(campaign) -> str:
    fit = getattr(campaign.icp, "fit_score", None) if campaign.icp_id else None
    return f'Opened segment "{campaign.name}"' + (f" ({fit}% fit)" if fit else "")


def campaign_for_enrollment(enrollment):
    """The autopilot campaign behind a sequence enrollment, if any."""
    if enrollment is None:
        return None
    from apps.outbound.models import AutopilotCampaign

    return AutopilotCampaign.objects.filter(email_sequence_id=enrollment.sequence_id).first()


# ---------------------------------------------------------------- reading


class BadCursor(ValueError):
    pass


def serialize(e) -> dict:
    return {
        "id": str(e.id),
        "at": e.created_at.isoformat(),
        "agent": e.agent,
        "kind": e.kind,
        "text": e.text,
        "campaign_id": str(e.campaign_id) if e.campaign_id else None,
        "lead_id": str(e.lead_id) if e.lead_id else None,
    }


def _encode(e) -> str:
    import base64

    return base64.urlsafe_b64encode(f"{e.created_at.isoformat()}|{e.id}".encode()).decode().rstrip("=")


def _decode(cursor: str):
    import base64
    import uuid
    from datetime import datetime

    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode()
        at_s, id_s = raw.split("|", 1)
        at = datetime.fromisoformat(at_s)
        if at.tzinfo is None:
            raise ValueError("naive timestamp")
        return at, uuid.UUID(id_s)
    except Exception as exc:  # noqa: BLE001 - any malformed cursor is the client's error
        raise BadCursor("Invalid cursor.") from exc


def page(
    workspace_id, *, cursor: str | None = None, limit: int = 15, lead_id=None, campaign_id=None
) -> dict:
    """Newest first, keyset-paginated on (created_at, id)."""
    from django.db.models import Q

    from apps.outbound.models import AgentEvent

    limit = max(1, min(int(limit), 50))
    qs = AgentEvent.objects.filter(workspace_id=workspace_id).order_by("-created_at", "-id")
    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    if campaign_id:
        qs = qs.filter(campaign_id=campaign_id)
    if cursor:
        at, last_id = _decode(cursor)
        qs = qs.filter(Q(created_at__lt=at) | Q(created_at=at, id__lt=last_id))
    rows = list(qs[: limit + 1])
    more = len(rows) > limit
    rows = rows[:limit]
    return {"results": [serialize(e) for e in rows], "next": _encode(rows[-1]) if more and rows else None}
