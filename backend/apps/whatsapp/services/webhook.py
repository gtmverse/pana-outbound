import hmac
import hashlib
from django.conf import settings

def verify_signature(payload: bytes, signature_header: str) -> bool:
    """
    Verifies the X-Hub-Signature-256 header against the payload using WHATSAPP_APP_SECRET.
    """
    if not signature_header or not signature_header.startswith('sha256='):
        return False
        
    secret = getattr(settings, 'WHATSAPP_APP_SECRET', '')
    if not secret:
        return False
        
    signature = signature_header.split('sha256=', 1)[1]
    
    expected_signature = hmac.new(
        key=secret.encode('utf-8'),
        msg=payload,
        digestmod=hashlib.sha256
    ).hexdigest()
    
    return hmac.compare_digest(expected_signature, signature)

#: How far along a send each status is. Meta does not guarantee delivery order,
#: so a late 'sent' can arrive after 'read' — and assigning it blindly moved the
#: record backwards, quietly under-reporting delivery and read rates by an amount
#: nobody could measure. 'failed' is terminal and always wins: a message that
#: failed did not get read afterwards.
STATUS_RANK = {
    'queued': 0,
    'sent': 1,
    'delivered': 2,
    'read': 3,
    'failed': 4,
}


def status_moves_forward(current: str | None, incoming: str | None) -> bool:
    """Whether `incoming` is genuinely newer progress than `current`.

    Unknown statuses are let through — a status Meta adds later should be
    recorded rather than silently dropped by a table written before it existed.
    """
    if not incoming:
        return False
    if current == incoming:
        return False
    current_rank = STATUS_RANK.get(current)
    incoming_rank = STATUS_RANK.get(incoming)
    if current_rank is None or incoming_rank is None:
        return True
    return incoming_rank > current_rank


def payload_fingerprint(payload: dict) -> str:
    """A stable hash of one webhook payload, for at-most-once processing."""
    import hashlib
    import json

    encoded = json.dumps(payload, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(encoded.encode('utf-8')).hexdigest()


def claim_rsvp_transition(invitation, new_status: str) -> bool:
    """Move the invitation to `new_status` exactly once. True if this call did it.

    Read-compare-save let two concurrent deliveries of the same reply both see
    the old status, both write, and both fire the signal — which advances the
    person's campaign enrolment twice. A conditional UPDATE is settled by the
    database: only one caller's statement matches a row, and the losers get 0.
    """
    from apps.events.models.invitation import EventInvitation

    changed = EventInvitation.objects.filter(
        pk=invitation.pk,
    ).exclude(status=new_status).update(status=new_status)
    if changed:
        # Keep the in-memory object honest for the signal receivers.
        invitation.status = new_status
    return bool(changed)


def process_webhook_payload(payload: dict):
    from apps.whatsapp.models import WhatsAppMessageLog
    from apps.events.models.invitation import EventInvitation
    from apps.whatsapp.signals import rsvp_accepted
    import logging

    logger = logging.getLogger(__name__)

    # At-most-once. Meta redelivers a batch it did not get a prompt 200 for, and
    # the RSVP branch below fires a signal that advances a campaign — replaying
    # that advances the same person twice. Status updates are idempotent, but
    # this is cheaper than making every branch defend itself.
    from django.db import IntegrityError

    from apps.whatsapp.models import WhatsAppWebhookEvent

    fingerprint = payload_fingerprint(payload)
    try:
        _, created = WhatsAppWebhookEvent.objects.get_or_create(
            payload_hash=fingerprint,
        )
    except IntegrityError:
        # Two workers took the same redelivery at once; the loser stops here.
        created = False
    if not created:
        logger.info(
            f"Skipping WhatsApp webhook already processed ({fingerprint[:12]}…)"
        )
        return

    entries = payload.get("entry", [])
    for entry in entries:
        changes = entry.get("changes", [])
        for change in changes:
            value = change.get("value", {})
            
            # 1. Handle message statuses (delivered, read, failed)
            statuses = value.get("statuses", [])
            for status_obj in statuses:
                message_id = status_obj.get("id")
                status = status_obj.get("status")
                
                if message_id and status:
                    # message_id is indexed but not unique, so .get() could raise
                    # MultipleObjectsReturned. That escaped to the view as a 500,
                    # and a 500 makes Meta redeliver the same batch forever — the
                    # identical trap the invitation lookup below was already fixed
                    # for. Newest first, because that is the send this status is
                    # most likely reporting on.
                    log_entry = (
                        WhatsAppMessageLog.objects
                        .filter(message_id=message_id)
                        .order_by('-created_at')
                        .first()
                    )
                    if log_entry is None:
                        logger.warning(f"WhatsAppMessageLog not found for message_id {message_id}")
                        continue

                    # Only ever move forward. Meta does not guarantee ordering,
                    # so a late 'sent' arriving after 'read' used to overwrite
                    # it — every such reordering silently under-reported the
                    # delivery and read rates the analytics tab shows.
                    if not status_moves_forward(log_entry.status, status):
                        logger.info(
                            f"Ignoring out-of-order WhatsApp status '{status}' "
                            f"for {message_id} (already '{log_entry.status}')"
                        )
                        continue

                    log_entry.status = status
                    if status == "failed":
                        errors = status_obj.get("errors", [])
                        if errors:
                            log_entry.error_message = errors[0].get("message", "Unknown error")
                    log_entry.save(update_fields=['status', 'error_message'])
                    logger.info(f"Updated WhatsAppMessageLog {message_id} to status: {status}")
                    if status == "failed":
                        # An invitation Meta never delivered leaves its
                        # enrollment waiting for an RSVP that cannot come.
                        from apps.whatsapp.services.campaign_enrollment import (
                            halt_enrollment_after_failed_invitation,
                            record_failed_send_on_enrollment,
                        )
                        halt_enrollment_after_failed_invitation(log_entry)

                        # Count it against the person either way, so a sequence
                        # that walked to the end without reaching them stops
                        # reporting itself as a clean 'completed'.
                        record_failed_send_on_enrollment(log_entry)

                        # Some failures are the recipient refusing us, not a
                        # transient problem: they blocked the business, or Meta
                        # is enforcing their marketing opt-out. Retrying those
                        # is what drives a number's quality rating down, and
                        # with one shared number that cost lands on every
                        # workspace.
                        from apps.whatsapp.services.opt_out import (
                            BLOCKED_ERROR_CODES,
                            suppress_number,
                        )

                        from apps.whatsapp.services.failure_alerts import (
                            alert_on_send_failure,
                        )

                        for error in status_obj.get("errors", []) or []:
                            if error.get("code") in BLOCKED_ERROR_CODES:
                                suppress_number(
                                    log_entry.recipient_phone,
                                    reason='blocked',
                                    original_text=str(error.get("message", ""))[:500],
                                )
                                break
                            # A template or credential failure reported
                            # asynchronously kills the rest of the campaign just
                            # as quietly as one reported at send time.
                            alert_on_send_failure(
                                log_entry,
                                meta_code=error.get("code"),
                                error_message=str(error.get("message", "")),
                            )
            
            # 2. Handle incoming messages (button replies like RSVP Accept/Decline)
            messages = value.get("messages", [])
            for msg in messages:
                msg_type = msg.get("type")

                # A text reply is how somebody says STOP. This branch did not
                # exist — only `button` was handled — so every "stop messaging
                # me" was discarded and the campaigns carried on. That is a Meta
                # policy violation, and on a shared sending number the resulting
                # blocks and spam reports degrade delivery for every workspace.
                if msg_type == "text":
                    body = (msg.get("text") or {}).get("body")
                    from apps.whatsapp.services.opt_out import handle_inbound_text
                    from apps.whatsapp.utils import mask_phone

                    outcome = handle_inbound_text(msg.get("from"), body)
                    if outcome:
                        logger.info(
                            f"Inbound WhatsApp text from "
                            f"{mask_phone(msg.get('from'))} resolved as '{outcome}'"
                        )
                    continue

                if msg_type == "button":
                    button = msg.get("button", {})
                    payload_text = button.get("payload")
                    context = msg.get("context", {})
                    original_msg_id = context.get("id")
                    
                    if original_msg_id and payload_text:
                        # .get() here used to raise MultipleObjectsReturned on a
                        # duplicate last_message_id, which escaped to the view and
                        # returned 500 — making Meta retry the same reply forever.
                        invitation = (
                            EventInvitation.objects
                            .filter(last_message_id=original_msg_id)
                            .order_by('-created_at')
                            .first()
                        )
                        if invitation is None:
                            logger.warning(
                                f"EventInvitation not found for original message_id {original_msg_id}"
                            )
                        else:
                            action = payload_text.lower()
                            # e.g., if button payload was set to 'accept' or 'decline' or contains those words
                            if "accept" in action or action == "yes":
                                if claim_rsvp_transition(invitation, "accepted"):
                                    logger.info(f"Invitation {invitation.id} accepted via WhatsApp")
                                    rsvp_accepted.send(sender=EventInvitation, invite=invitation)

                            elif "decline" in action or action == "no":
                                if claim_rsvp_transition(invitation, "declined"):
                                    logger.info(f"Invitation {invitation.id} declined via WhatsApp")
                                    from apps.whatsapp.signals import rsvp_declined
                                    rsvp_declined.send(sender=EventInvitation, invite=invitation)

