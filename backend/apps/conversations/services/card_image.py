"""
The visitor's business card, photographed after the recording.

    POST   .../conversations/<id>/card-image/presign/   {content_type, filename?}  -> a presigned PUT
    POST   .../conversations/<id>/card-image/confirm/   {s3_key}                   -> the upload is checked and kept
    GET    .../conversations/<id>/card-image/                                      -> status + a short-lived view link
    POST   .../conversations/<id>/card-scan/            {refresh?}                 -> OCR of the stored card

The phone uploads straight to S3 under mathiverse/<workspace>/conversation-cards/<conversation>/.
Only the S3 key is stored (card_image_s3_key). The bucket is public-read, so no endpoint hands out
the plain object URL: the view link is signed and expires. Linking the conversation to a lead
(lead_link.link_lead) copies the card into that lead's "Business cards" assets (attach_to_lead),
and so does confirming a card on a conversation that already has its lead. The scan only reads:
it saves nothing on the lead, the phone compares it with the voice summary and then saves the lead.
"""
import logging
import uuid
from datetime import timezone as dt_timezone

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from apps.attachments.models import get_s3_client
from apps.leads.services import lead_card_scan_service as cards

logger = logging.getLogger(__name__)

KEY_MARKER = "conversation-cards"  # must stay in lead_card_scan_service.STAGING_KEY_MARKERS
VIEW_LINK_SECONDS = 3600
UPLOAD_LINK_SECONDS = 900
CARD_FILENAME = "business-card"


class StorageUnavailable(APIException):
    status_code = 503
    default_detail = "Card storage is not available right now. Try again."
    default_code = "storage_unavailable"


class CardNotUploaded(APIException):
    status_code = 409
    default_detail = "No card image has been uploaded for this conversation."
    default_code = "no_card_image"


def _client():
    return get_s3_client()


def _bucket():
    bucket = cards._s3_bucket()
    if not bucket:
        raise StorageUnavailable()
    return bucket


def key_prefix(conversation):
    return f"mathiverse/{conversation.workspace_id}/{KEY_MARKER}/{conversation.id}/"


def _normal_type(content_type):
    content_type = (content_type or "").lower().split(";")[0].strip()
    return "image/jpeg" if content_type == "image/jpg" else content_type


def presign_upload(conversation, content_type, filename=""):
    """
    A presigned PUT for one card photo. Nothing is stored on the conversation until confirm():
    a presign that was never used leaves no card behind. The phone must send the same
    Content-Type header it asked for here.
    """
    content_type = _normal_type(content_type)
    if content_type not in cards.ALLOWED_CONTENT_TYPES:
        raise ValidationError({"content_type": ["Only JPEG or PNG images are supported."]})
    ext = cards._ext_for_content_type(content_type, filename)
    key = f"{key_prefix(conversation)}{uuid.uuid4()}{ext}"
    try:
        url = _client().generate_presigned_url(
            "put_object",
            Params={"Bucket": _bucket(), "Key": key, "ContentType": content_type},
            ExpiresIn=UPLOAD_LINK_SECONDS,
        )
    except StorageUnavailable:
        raise
    except Exception:
        logger.exception("Conversation %s: presigning the card upload failed", conversation.id)
        raise StorageUnavailable()
    return {
        "upload_url": url,
        "s3_key": key,
        "content_type": content_type,
        "method": "PUT",
        "expires_in": UPLOAD_LINK_SECONDS,
    }


def _delete_object(key):
    if not key:
        return
    try:
        _client().delete_object(Bucket=_bucket(), Key=key)
    except Exception:
        logger.warning("Could not delete card image %s", key, exc_info=True)


def confirm_upload(conversation, s3_key):
    """
    The phone says it finished the PUT. Checks the key is one this conversation's presign could have
    made and that the object is there and a sane size, then keeps it (replacing an earlier card:
    the old scan is cleared and the old object deleted). A conversation that already has its lead
    gets the card in the lead's assets right away. Returns the conversation.
    """
    s3_key = (s3_key or "").strip()
    if not s3_key.startswith(key_prefix(conversation)) or ".." in s3_key:
        raise ValidationError({"s3_key": ["This key does not belong to this conversation."]})
    try:
        head = _client().head_object(Bucket=_bucket(), Key=s3_key)
    except StorageUnavailable:
        raise
    except Exception:
        raise ValidationError({"s3_key": ["Nothing was uploaded to this key. Upload the image, then confirm."]})
    size = int(head.get("ContentLength") or 0)
    content_type = _normal_type(head.get("ContentType"))
    if size <= 0 or size > cards.MAX_IMAGE_BYTES:
        _delete_object(s3_key)
        raise ValidationError({"s3_key": ["The image must be between 1 byte and 5 MB."]})
    if content_type not in cards.ALLOWED_CONTENT_TYPES:
        _delete_object(s3_key)
        raise ValidationError({"s3_key": ["Only JPEG or PNG images are supported."]})

    previous = conversation.card_image_s3_key
    conversation.card_image_s3_key = s3_key
    conversation.card_image_content_type = content_type
    conversation.card_scan = {}
    conversation.card_attachment_id = None
    conversation.save(update_fields=[
        "card_image_s3_key", "card_image_content_type", "card_scan", "card_attachment_id", "updated_at",
    ])
    if previous and previous != s3_key:
        _delete_object(previous)
    if conversation.lead_id:
        attach_to_lead(conversation, conversation.lead)
    return conversation


def view_url(conversation):
    """A signed GET link that expires, or None when there is no card (or signing failed)."""
    if not conversation.card_image_s3_key:
        return None
    try:
        return _client().generate_presigned_url(
            "get_object",
            Params={"Bucket": _bucket(), "Key": conversation.card_image_s3_key},
            ExpiresIn=VIEW_LINK_SECONDS,
        )
    except Exception:
        logger.warning("Conversation %s: signing the card view link failed", conversation.id, exc_info=True)
        return None


def summary(conversation):
    return {
        "uploaded": bool(conversation.card_image_s3_key),
        "scanned": bool(conversation.card_scan),
        "attached": bool(conversation.card_attachment_id),
    }


def attach_to_lead(conversation, lead):
    """
    Copy the card into the lead's "Business cards" assets, once per conversation-and-lead
    (card_attachment_id). Never raises: a failed copy must not undo a link or a saved lead, and
    the next link or confirm tries again. Runs in a savepoint so a database error inside it cannot
    poison the caller's transaction. Returns the Attachment, or None.
    """
    if not conversation.card_image_s3_key or conversation.card_attachment_id:
        return None
    try:
        with transaction.atomic():
            attachment = cards.attach_card_image_to_lead(
                lead,
                s3_key=conversation.card_image_s3_key,
                content_type=conversation.card_image_content_type or "image/jpeg",
                filename=CARD_FILENAME + cards._ext_for_content_type(conversation.card_image_content_type),
                user=conversation.created_by,
            )
            conversation.card_attachment_id = attachment.id
            conversation.save(update_fields=["card_attachment_id", "updated_at"])
        return attachment
    except Exception:
        logger.exception("Conversation %s: copying the card to lead %s failed", conversation.id, lead.id)
        conversation.card_attachment_id = None
        return None


def scan(conversation, user, refresh=False):
    """
    OCR of the stored card, in the lead form's field names. Cached on the conversation: asking
    again returns the first result without a second charge unless refresh is true. Raises
    CardNotUploaded, or PlanGateError (the caller answers 403) when the plan has no scans left.
    """
    if not conversation.card_image_s3_key:
        raise CardNotUploaded()
    if conversation.card_scan and not refresh:
        return {**conversation.card_scan, "cached": True}

    from apps.billing.entitlements import assert_quota, count_badge_scans
    from apps.billing.services.credits.context import credits_scope
    from apps.billing.services.credits.product import (
        ACTION_LEAD_OCR_CARD,
        assert_product_credits_available,
        charge_ocr_credits,
        product_credits_primary,
    )
    from apps.leads.services.lead_ocr_service import LeadOcrService

    workspace = conversation.workspace
    if product_credits_primary():
        assert_product_credits_available(workspace, ACTION_LEAD_OCR_CARD)
    else:
        assert_quota(workspace, "badge_scans", used=count_badge_scans(workspace), delta=1)

    try:
        body = _client().get_object(Bucket=_bucket(), Key=conversation.card_image_s3_key)["Body"].read()
    except StorageUnavailable:
        raise
    except Exception:
        logger.exception("Conversation %s: reading the card image failed", conversation.id)
        raise StorageUnavailable()

    reference = uuid.uuid4().hex
    with credits_scope(
        workspace_id=conversation.workspace_id,
        user_id=getattr(user, "id", None),
        feature="lead_ocr",
        reference_type="ocr_extract",
        reference_id=reference,
    ):
        extracted, confidence, method = LeadOcrService().extract_from_bytes(
            body, content_type=conversation.card_image_content_type or "image/jpeg",
        )
    charge_ocr_credits(
        workspace=workspace, user=user, extracted=extracted,
        reference_type="ocr_extract", reference_id=reference,
    )

    fields = cards.extracted_to_lead_fields(extracted)
    fields.pop("source", None)  # the lead's source is "conversation"; the card is not it
    result = {
        "fields": fields,
        "method": method,
        "confidence": round(float(confidence or 0), 2),
        "scanned_at": timezone.now().astimezone(dt_timezone.utc).isoformat(),
    }
    conversation.card_scan = result
    conversation.save(update_fields=["card_scan", "updated_at"])
    return {**result, "cached": False}


def delete_card(conversation):
    """The conversation is being deleted: remove its staging object. The copy in a lead's assets stays."""
    _delete_object(conversation.card_image_s3_key)
