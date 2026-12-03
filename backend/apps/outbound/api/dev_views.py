"""Dev-only endpoint used by scripts/dev_mail_server.py to simulate prospect replies.

Mounted only when DEBUG and SMTP_ALLOW_LOCAL_HOSTS are on, and only answers
requests from this machine. It records the reply exactly as reply detection
would (store_detected_reply), so the AI reply agent runs on it.
"""

from __future__ import annotations

import json
import uuid

from django.conf import settings
from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

LOOPBACK = {"127.0.0.1", "::1"}


def _normalize(mime_id: str) -> str:
    value = (mime_id or "").strip()
    return value if not value or value.startswith("<") else f"<{value}>"


@csrf_exempt
@require_POST
def simulate_inbound_reply(request):
    if not (settings.DEBUG and getattr(settings, "SMTP_ALLOW_LOCAL_HOSTS", False)):
        return JsonResponse({"error": "Not available."}, status=404)
    if request.META.get("REMOTE_ADDR") not in LOOPBACK:
        return JsonResponse({"error": "Local requests only."}, status=403)

    from apps.email_campaigns.models import EmailSendLog
    from apps.email_campaigns.services.reply_detection import store_detected_reply
    from apps.outbound.models import ReplyTriage

    try:
        data = json.loads(request.body or b"{}")
    except ValueError:
        return JsonResponse({"error": "Invalid JSON."}, status=400)

    body = (data.get("body") or "").strip()
    from_email = (data.get("from_email") or "").strip().lower()
    if not body or not from_email:
        return JsonResponse({"error": "from_email and body are required."}, status=400)

    logs = EmailSendLog.objects.select_related("sequence_enrollment__sequence").filter(
        sequence_enrollment__isnull=False
    )
    in_reply_to = _normalize(data.get("in_reply_to") or "")
    send_log = logs.filter(mime_message_id=in_reply_to).first() if in_reply_to else None
    if send_log is None:
        # Fall back to the latest email sent to this address (e.g. replying to an auto-reply).
        send_log = logs.filter(recipient_email__iexact=from_email).order_by("-created_at").first()
    if send_log is None:
        return JsonResponse(
            {"error": "No sequence email found for that message or address. Only emails sent by a campaign can be replied to."},
            status=404,
        )

    enrollment = send_log.sequence_enrollment
    with transaction.atomic():
        reply = store_detected_reply(enrollment, send_log, {
            "provider_message_id": f"devmail-{uuid.uuid4().hex}",
            "mime_message_id": f"<devmail-{uuid.uuid4().hex}@dev.local>",
            "from_email": from_email,
            "from_name": "",
            "subject": data.get("subject") or "",
            "snippet": body[:200],
            "body_text": body,
            "received_at": timezone.now().isoformat(),
        })

    # Celery runs eagerly locally, so triage has normally finished by now.
    triage = ReplyTriage.objects.filter(reply=reply).first()
    return JsonResponse({
        "reply_id": str(reply.id),
        "triage": {
            "intent": triage.intent,
            "action": triage.action,
            "summary": triage.summary,
            "error": triage.error,
        } if triage else None,
    })
