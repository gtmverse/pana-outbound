import logging
import requests
from django.conf import settings
# pyrefly: ignore [missing-import]
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.utils import mask_phone

logger = logging.getLogger(__name__)

META_GRAPH_API_VERSION = "v19.0"
META_GRAPH_API_URL = f"https://graph.facebook.com/{META_GRAPH_API_VERSION}"

def send_whatsapp_message(template_name, recipient_phone, variables=None, media_url=None, media_type=None, language_code="en_US", event_id=None, log_entry=None, header_text_variables=None, button_variables=None):
    """
    Sends a template WhatsApp message via the Meta Cloud API.

    :param template_name: Name of the approved WhatsApp template.
    :param recipient_phone: Recipient phone number (with country code, no +).
    :param variables: List of strings for body variables (positional: {{1}}, {{2}}).
    :param media_url: URL for header media (if the template requires a media header).
    :param media_type: Type of media ('image', 'document', 'video').
    :param language_code: Language code of the template.
    :param event_id: Optional ID of the event this message relates to.
    :param log_entry: Optional existing WhatsAppMessageLog instance to use (for idempotency).
    :param header_text_variables: List of strings for text-based header variables.
    :param button_variables: Dict mapping button index (int) to variable string. e.g. {0: "uuid1", 1: "uuid2"}
    :return: dict response from Meta API
    """
    # Check if WhatsApp is enabled for the workspace
    if event_id:
        from apps.events.models.event import Event
        try:
            event = Event.objects.select_related('workspace').get(id=event_id)
            if event.workspace and not event.workspace.is_whatsapp_enabled:
                logger.info(
                    f"WhatsApp messaging is disabled for workspace "
                    f"{event.workspace.id}. Skipping message to "
                    f"{mask_phone(recipient_phone)}."
                )
                if log_entry:
                    log_entry.status = WhatsAppMessageLog.MessageStatus.FAILED
                    log_entry.error_message = "WhatsApp is disabled for this workspace."
                    log_entry.save(update_fields=['status', 'error_message'])
                return {"skipped": True, "reason": "whatsapp_disabled_for_workspace"}
        except Event.DoesNotExist:
            logger.warning(f"Event {event_id} not found when checking workspace WhatsApp status.")

    # Last line of defence for "stop messaging me". The per-lead opt_out flag is
    # set on every lead row holding the number, but a lead created *after* the
    # suppression — a later CSV import, a new form submission in another
    # workspace — starts with the flag clear and would be messaged anyway. The
    # suppression list is keyed on the number itself, which is the only thing
    # that survives being a different lead row.
    #
    # Checked here rather than in each sender because every send goes through
    # this function, and a new sender added later gets the check for free.
    from apps.whatsapp.services.opt_out import is_suppressed

    if is_suppressed(recipient_phone):
        logger.info(
            f"Skipping WhatsApp message to a suppressed number "
            f"(template={template_name})."
        )
        if log_entry:
            log_entry.status = WhatsAppMessageLog.MessageStatus.FAILED
            log_entry.error_message = "Recipient has opted out of WhatsApp messages."
            log_entry.save(update_fields=['status', 'error_message'])
        return {"skipped": True, "reason": "recipient_suppressed"}

    if log_entry is None:
        log_entry, _ = WhatsAppMessageLog.objects.get_or_create(
            event_id=event_id,
            recipient_phone=str(recipient_phone).replace('+', ''),
            template_name=template_name,
            defaults={'status': WhatsAppMessageLog.MessageStatus.QUEUED}
        )

    token = getattr(settings, 'META_WHATSAPP_ACCESS_TOKEN', None)
    phone_number_id = getattr(settings, 'META_WHATSAPP_PHONE_NUMBER_ID', None)

    if not token or not phone_number_id:
        error_msg = "WhatsApp Meta API configuration missing."
        logger.error(error_msg)
        log_entry.status = WhatsAppMessageLog.MessageStatus.FAILED
        log_entry.error_message = error_msg
        log_entry.save(update_fields=['status', 'error_message'])
        # Nothing sends for anyone until this is fixed, and the only trace used
        # to be a log line on a worker nobody reads.
        from apps.whatsapp.services.failure_alerts import alert_on_send_failure

        alert_on_send_failure(log_entry, error_message=error_msg)
        raise ValueError("META_WHATSAPP_ACCESS_TOKEN or META_WHATSAPP_PHONE_NUMBER_ID is not configured.")

    url = f"{META_GRAPH_API_URL}/{phone_number_id}/messages"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }

    components = []

    # Handle Media Header OR Text Header (Templates usually have one or the other)
    if media_url and media_type:
        header_component = {
            "type": "header",
            "parameters": [
                {
                    "type": media_type,
                    media_type: {
                        "link": media_url
                    }
                }
            ]
        }
        components.append(header_component)
    elif header_text_variables:
        header_component = {
            "type": "header",
            "parameters": [{"type": "text", "text": str(var)} for var in header_text_variables]
        }
        components.append(header_component)

    # Handle Body Variables
    if variables:
        body_component = {
            "type": "body",
            "parameters": [{"type": "text", "text": str(var)} for var in variables]
        }
        components.append(body_component)

    # Handle Dynamic Button URL Variables
    if button_variables:
        for btn_index, btn_value in button_variables.items():
            btn_component = {
                "type": "button",
                "sub_type": "url",
                "index": str(btn_index),
                "parameters": [
                    {
                        "type": "text",
                        "text": str(btn_value)
                    }
                ]
            }
            components.append(btn_component)

    payload = {
        "messaging_product": "whatsapp",
        "to": str(recipient_phone).replace('+', ''),
        "type": "template",
        "template": {
            "name": template_name,
            "language": {
                "code": language_code
            },
            "components": components
        }
    }

    logger.info(
        f"Sending WhatsApp message to {mask_phone(recipient_phone)} "
        f"using template {template_name}"
    )
    
    try:
        response = requests.post(url, headers=headers, json=payload, timeout=10)
        response.raise_for_status()
        resp_data = response.json()
        
        # Parse message_id if available
        if "messages" in resp_data and len(resp_data["messages"]) > 0:
            log_entry.message_id = resp_data["messages"][0].get("id")
        
        log_entry.status = WhatsAppMessageLog.MessageStatus.SENT
        log_entry.save(update_fields=['status', 'message_id'])
        return resp_data
        
    except requests.exceptions.RequestException as e:
        error_body = e.response.text if getattr(e, 'response', None) is not None else str(e)
        logger.error(f"WhatsApp API Error: {error_body}")
        log_entry.status = WhatsAppMessageLog.MessageStatus.FAILED
        log_entry.error_message = error_body
        log_entry.save(update_fields=['status', 'error_message'])

        # A rejected template or a dead token fails every remaining send the
        # same way. Raised here as well as from the status webhook because Meta
        # reports these two synchronously — the campaign would otherwise be
        # dead before any webhook arrived to say so.
        meta_code = None
        response_obj = getattr(e, 'response', None)
        if response_obj is not None:
            try:
                meta_code = (response_obj.json() or {}).get('error', {}).get('code')
            except ValueError:
                meta_code = None

        from apps.whatsapp.services.failure_alerts import alert_on_send_failure

        alert_on_send_failure(
            log_entry, meta_code=meta_code, error_message=error_body,
        )

        # Meta rejecting the send outright never reaches the status webhook, so
        # this is the only place that failure can be counted against the
        # person's enrolment. Without it a sequence whose every step was
        # rejected still ends up marked 'completed'.
        from apps.whatsapp.services.campaign_enrollment import (
            record_failed_send_on_enrollment,
        )

        try:
            record_failed_send_on_enrollment(log_entry)
        except Exception:
            # Bookkeeping must not replace the real error on its way out.
            logger.exception('Could not record the failed send on its enrollment')
        raise
