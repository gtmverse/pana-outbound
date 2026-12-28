"""Reply agent API, mounted under /api/v1/<workspace_id>/outbound/replies/."""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.outbound.api.views import OutboundPagination, OutboundView, _error
from apps.outbound.models import ReplyTriage
from apps.outbound.services import reply_agent


def _lead_name(lead) -> str:
    if not lead:
        return ""
    return (lead.display_name or f"{lead.first_name or ''} {lead.last_name or ''}").strip()


def serialize_triage(t: ReplyTriage) -> dict:
    reply = t.reply
    enrollment_id = reply.sequence_enrollment_id
    lead = reply.sequence_enrollment.lead if enrollment_id and reply.sequence_enrollment else None
    campaign = t.campaign_lead.campaign if t.campaign_lead_id and t.campaign_lead else None
    received = reply.received_at or reply.detected_at
    return {
        "id": str(t.id),
        "thread_id": f"email:{enrollment_id}" if enrollment_id else None,
        "intent": t.intent,
        "confidence": t.confidence,
        "summary": t.summary,
        "action": t.action,
        "draft": t.draft,
        "sent_body": t.sent_body,
        "error": t.error,
        "resume_at": t.resume_at.isoformat() if t.resume_at else None,
        # A time Echo confirmed is free; booked when the reply is sent.
        "meeting_at": t.meeting_at.isoformat() if t.meeting_at else None,
        "meeting_link": t.meeting_link,
        "received_at": received.isoformat() if received else None,
        "subject": reply.subject,
        "snippet": reply_agent.reply_text(reply)[:300],
        "lead": (
            {
                "id": str(lead.id),
                "slug": getattr(lead, "slug", "") or "",
                "name": _lead_name(lead),
                "title": lead.job_title,
                "company": lead.company,
                "email": lead.email,
            }
            if lead
            else {"id": None, "slug": "", "name": reply.from_name, "title": "", "company": "", "email": reply.from_email}
        ),
        "campaign": {"id": str(campaign.id), "name": campaign.name} if campaign else None,
    }


class ReplyListView(OutboundView, APIView):
    """GET ?intent=a,b&action=x,y&campaign=<id> — newest first, paginated."""
    area = "replies"

    def get(self, request, workspace_id):
        qs = ReplyTriage.objects.filter(workspace_id=workspace_id).select_related(
            "reply",
            "reply__sequence_enrollment",
            "reply__sequence_enrollment__lead",
            "campaign_lead__campaign",
        )
        intents = [v for v in (request.query_params.get("intent") or "").split(",") if v]
        actions = [v for v in (request.query_params.get("action") or "").split(",") if v]
        campaign = request.query_params.get("campaign")
        if intents:
            qs = qs.filter(intent__in=intents)
        if actions:
            qs = qs.filter(action__in=actions)
        if campaign:
            qs = qs.filter(campaign_lead__campaign_id=campaign)
        qs = qs.order_by("-reply__received_at", "-created_at")
        paginator = OutboundPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response([serialize_triage(t) for t in page])


class ReplyActionView(OutboundView, APIView):
    """POST send {body?} | dismiss | retriage."""
    area = "replies"
    method_actions = {"POST": "edit"}

    ACTIONS = {"send", "dismiss", "retriage"}

    def post(self, request, workspace_id, triage_id, action):
        if action not in self.ACTIONS:
            return _error("Unknown action.", status.HTTP_404_NOT_FOUND)
        triage = get_object_or_404(
            ReplyTriage.objects.select_related("reply", "reply__sequence_enrollment"),
            id=triage_id,
            workspace_id=workspace_id,
        )
        try:
            if action == "send":
                body = request.data.get("body") if isinstance(request.data, dict) else None
                if body is not None and not isinstance(body, str):
                    return _error("body must be a string.")
                triage = reply_agent.send_draft(triage, body)
            elif action == "dismiss":
                triage = reply_agent.dismiss(triage)
            else:
                triage = reply_agent.triage_reply(triage.reply_id, force=True)
        except reply_agent.ReplyActionError as exc:
            return _error(str(exc))
        triage = ReplyTriage.objects.select_related(
            "reply", "reply__sequence_enrollment__lead", "campaign_lead__campaign"
        ).get(id=triage.id)
        return Response(serialize_triage(triage))
