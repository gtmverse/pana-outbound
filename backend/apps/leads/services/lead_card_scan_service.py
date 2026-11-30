"""
Bulk / single business-card scan: OCR → create or recapture lead → attach image asset.
"""

from __future__ import annotations

import json
import logging
import os
import uuid
from io import BytesIO
from typing import Any, Iterable, Optional

from django.conf import settings
from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from apps.attachments.models import Attachment, get_s3_client
from apps.leads.models import Lead, LeadAssetGroup
from apps.leads.models.card_scan import LeadCardScanBatch, LeadCardScanItem
from apps.leads.services.lead_dedup import (
    clean_identity_value,
    find_duplicate_lead,
    lead_identity_name,
    lock_lead_identity,
    normalize_lead_email,
)
from apps.leads.services.lead_ocr_contacts import (
    digits_only,
    extras_for_lead,
    merge_additional_list,
)
from apps.leads.services.lead_ocr_service import LeadOcrService
from apps.leads.services.lead_recapture import MERGE_SCALAR_FIELDS, recapture_lead
from apps.leads.validators import normalize_lead_website

logger = logging.getLogger(__name__)

MAX_BATCH_IMAGES = 50
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_ITEM_NOTES_CHARS = 5000
ALLOWED_CONTENT_TYPES = frozenset({"image/jpeg", "image/jpg", "image/png"})
# Company is part of the lead identity (First Name + Company), so a card
# without one cannot become a lead.
SCAN_COMPANY_REQUIRED = "Company is required — no company name was found on the card"
ALLOWED_INTEREST_LEVELS = frozenset({"cold", "warm", "hot"})
ALLOWED_COMPANY_SIZES = frozenset({"startup", "smb", "mid_market", "enterprise"})
ALLOWED_PURCHASE_TIMELINES = frozenset(
    {"immediate", "0_30_days", "1_3_months", "3_6_months", "future", "unknown"}
)
ALLOWED_DEAL_BUDGETS = frozenset(
    {"under_5k", "5k_20k", "20k_50k", "50k_100k", "100k_plus", "unknown"}
)
ALLOWED_CUSTOMER_TYPES = frozenset(
    {"prospect", "customer", "partner", "champion", "unknown"}
)
ALLOWED_MEETING_INTENTS = frozenset({"yes", "no", "unknown"})
ALLOWED_PREFERRED_CONTACT = frozenset({"email", "phone", "whatsapp", "linkedin"})
BUSINESS_CARDS_GROUP_NAME = "Business cards"
# Staging keys attach_card_image_to_lead may copy into a lead's own path: batch scans, and the
# card photographed against a voice conversation (apps/conversations/services/card_image.py).
STAGING_KEY_MARKERS = ("/lead-card-scans/", "/conversation-cards/")
SOURCE_OCR = "ocr"
ALLOWED_LEAD_SOURCES = frozenset(code for code, _ in Lead.SOURCE_CHOICES)

# Keys accepted on presign files[] (same names as mobile lead create).
CAPTURE_FIELD_KEYS = frozenset(
    {
        "interested_in",
        "decision_role",
        "decision_maker",
        "purchase_timeline",
        "deal_budget_range",
        "company_size",
        "customer_type",
        "meeting_intent",
        "preferred_contact_method",
        "next_action",
        "detailed_next_action",
        "follow_up_reminder",
        "next_follow_up_date",
        "consent_given",
        "assigned_to_id",
        "status",
        "source",
    }
)
# Extra form keys accepted on quick-lead / multipart (not in CAPTURE_FIELD_KEYS).
CAPTURE_META_KEYS = CAPTURE_FIELD_KEYS | frozenset(
    {
        "notes",
        "event_interest_level",
        "interest_level",
        "assigned_to",
        "demo_booking",
    }
)
JSON_CAPTURE_KEYS = frozenset({"interested_in", "demo_booking"})


def _is_empty(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    if isinstance(value, (list, dict)):
        return len(value) == 0
    return False


def _require_choice(
    filename: str,
    field: str,
    raw: Any,
    allowed: frozenset[str],
    *,
    legacy: Optional[dict[str, str]] = None,
) -> Optional[str]:
    if raw is None or raw == "":
        return None
    slug = str(raw).strip().lower()
    if legacy:
        slug = legacy.get(slug, slug)
    if slug not in allowed:
        choices = ", ".join(sorted(allowed))
        raise ValueError(f"{filename}: {field} must be one of: {choices}")
    return slug


def parse_item_capture_annotations(
    meta: dict[str, Any],
    *,
    filename: str = "card.jpg",
    workspace_id=None,
) -> tuple[str, Optional[str], dict[str, Any]]:
    """
    Optional per-file notes + qualification/follow-up from presign files[].
    Returns (notes, event_interest_level|None, capture_fields).
    Uses the same field names as mobile lead create.
    """
    from datetime import datetime, time

    from django.utils.dateparse import parse_date, parse_datetime

    from apps.leads.follow_up_choices import DETAILED_NEXT_ACTION_MAX_LENGTH
    from apps.leads.qualification_choices import (
        DECISION_ROLE_VALUES,
        INTERESTED_IN_VALUES,
    )
    from apps.leads.services.lead_assignee import (
        ASSIGNEE_VALIDATION_MESSAGE,
        resolve_workspace_assignee_user_id,
    )
    from apps.leads.services.lead_follow_up import (
        normalize_detailed_next_action,
        normalize_follow_up_reminder,
        normalize_next_action,
    )
    from apps.leads.services.lead_qualification import (
        LEGACY_EVENT_INTEREST_LEVEL,
        LEGACY_PURCHASE_TIMELINE,
        normalize_decision_role,
        normalize_interested_in,
        sync_decision_maker_from_role,
    )

    notes = str(meta.get("notes") or "").strip()
    if len(notes) > MAX_ITEM_NOTES_CHARS:
        raise ValueError(
            f"{filename}: notes too long (max {MAX_ITEM_NOTES_CHARS} characters)"
        )

    raw_interest = meta.get("event_interest_level")
    if raw_interest is None or raw_interest == "":
        raw_interest = meta.get("interest_level")
    event_interest_level = _require_choice(
        filename,
        "event_interest_level",
        raw_interest,
        ALLOWED_INTEREST_LEVELS,
        legacy=LEGACY_EVENT_INTEREST_LEVEL,
    )

    fields: dict[str, Any] = {}

    if "interested_in" in meta and meta.get("interested_in") not in (None, ""):
        raw_interest_in = meta.get("interested_in")
        if isinstance(raw_interest_in, str):
            slug = raw_interest_in.strip()
            if slug and slug not in INTERESTED_IN_VALUES:
                raise ValueError(
                    f"{filename}: interested_in contains invalid value '{slug}'"
                )
        elif isinstance(raw_interest_in, list):
            for item in raw_interest_in:
                slug = str(item or "").strip()
                if slug and slug not in INTERESTED_IN_VALUES:
                    raise ValueError(
                        f"{filename}: interested_in contains invalid value '{slug}'"
                    )
        else:
            raise ValueError(
                f"{filename}: interested_in must be a string or array of strings"
            )
        normalized = normalize_interested_in(raw_interest_in)
        if normalized:
            fields["interested_in"] = normalized

    if "decision_role" in meta and meta.get("decision_role") not in (None, ""):
        role = normalize_decision_role(meta.get("decision_role"))
        if not role:
            choices = ", ".join(sorted(DECISION_ROLE_VALUES))
            raise ValueError(f"{filename}: decision_role must be one of: {choices}")
        fields["decision_role"] = role
        fields["decision_maker"] = sync_decision_maker_from_role(role)
    elif meta.get("decision_maker") is True:
        fields["decision_maker"] = True
        fields["decision_role"] = "decision_maker"

    company_size = _require_choice(
        filename, "company_size", meta.get("company_size"), ALLOWED_COMPANY_SIZES
    )
    if company_size is not None and "company_size" in meta:
        fields["company_size"] = company_size

    purchase_timeline = _require_choice(
        filename,
        "purchase_timeline",
        meta.get("purchase_timeline"),
        ALLOWED_PURCHASE_TIMELINES,
        legacy=LEGACY_PURCHASE_TIMELINE,
    )
    if purchase_timeline is not None and "purchase_timeline" in meta:
        fields["purchase_timeline"] = purchase_timeline

    deal_budget = _require_choice(
        filename,
        "deal_budget_range",
        meta.get("deal_budget_range"),
        ALLOWED_DEAL_BUDGETS,
    )
    if deal_budget is not None and "deal_budget_range" in meta:
        fields["deal_budget_range"] = deal_budget

    customer_type = _require_choice(
        filename, "customer_type", meta.get("customer_type"), ALLOWED_CUSTOMER_TYPES
    )
    if customer_type is not None and "customer_type" in meta:
        fields["customer_type"] = customer_type

    meeting_intent = _require_choice(
        filename, "meeting_intent", meta.get("meeting_intent"), ALLOWED_MEETING_INTENTS
    )
    if meeting_intent is not None and "meeting_intent" in meta:
        fields["meeting_intent"] = meeting_intent

    preferred = _require_choice(
        filename,
        "preferred_contact_method",
        meta.get("preferred_contact_method"),
        ALLOWED_PREFERRED_CONTACT,
    )
    if preferred is not None and "preferred_contact_method" in meta:
        fields["preferred_contact_method"] = preferred

    if "next_action" in meta and meta.get("next_action") not in (None, ""):
        next_action = normalize_next_action(meta.get("next_action"))
        if not next_action:
            raise ValueError(f"{filename}: next_action is invalid")
        fields["next_action"] = next_action

    if "follow_up_reminder" in meta and meta.get("follow_up_reminder") not in (
        None,
        "",
    ):
        reminder = normalize_follow_up_reminder(meta.get("follow_up_reminder"))
        if not reminder:
            raise ValueError(f"{filename}: follow_up_reminder is invalid")
        fields["follow_up_reminder"] = reminder

    if "detailed_next_action" in meta and meta.get("detailed_next_action") not in (
        None,
        "",
    ):
        detailed = normalize_detailed_next_action(meta.get("detailed_next_action"))
        if len(detailed) > DETAILED_NEXT_ACTION_MAX_LENGTH:
            raise ValueError(
                f"{filename}: detailed_next_action too long "
                f"(max {DETAILED_NEXT_ACTION_MAX_LENGTH} characters)"
            )
        if detailed:
            fields["detailed_next_action"] = detailed

    if "next_follow_up_date" in meta and meta.get("next_follow_up_date") not in (
        None,
        "",
    ):
        raw_dt = meta.get("next_follow_up_date")
        if not isinstance(raw_dt, str):
            raise ValueError(
                f"{filename}: next_follow_up_date must be an ISO date or datetime string"
            )
        text = raw_dt.strip()
        parsed = parse_datetime(text)
        if parsed is None:
            day = parse_date(text)
            if day is not None:
                naive = datetime.combine(day, time.min)
                parsed = (
                    timezone.make_aware(naive)
                    if timezone.is_naive(naive)
                    else naive
                )
        if parsed is None:
            raise ValueError(
                f"{filename}: next_follow_up_date must be an ISO date (YYYY-MM-DD) "
                "or datetime"
            )
        fields["next_follow_up_date"] = parsed.isoformat()

    if "consent_given" in meta and meta.get("consent_given") is not None:
        raw_consent = meta.get("consent_given")
        if isinstance(raw_consent, bool):
            fields["consent_given"] = raw_consent
        elif str(raw_consent).strip().lower() in ("1", "true", "yes"):
            fields["consent_given"] = True
        elif str(raw_consent).strip().lower() in ("0", "false", "no"):
            fields["consent_given"] = False
        else:
            raise ValueError(f"{filename}: consent_given must be a boolean")

    raw_assignee = meta.get("assigned_to_id")
    if raw_assignee in (None, ""):
        raw_assignee = meta.get("assigned_to")
    if raw_assignee not in (None, ""):
        if not workspace_id:
            raise ValueError(
                f"{filename}: assigned_to_id requires a workspace context"
            )
        resolved = resolve_workspace_assignee_user_id(workspace_id, raw_assignee)
        if not resolved:
            raise ValueError(f"{filename}: {ASSIGNEE_VALIDATION_MESSAGE}")
        # Store resolved user id (membership id is accepted as input).
        fields["assigned_to_id"] = resolved

    if "status" in meta and meta.get("status") not in (None, ""):
        if not workspace_id:
            raise ValueError(f"{filename}: status requires a workspace context")
        from apps.leads.services.lead_status_service import validate_lead_status_slug

        try:
            fields["status"] = validate_lead_status_slug(
                workspace_id, str(meta.get("status"))
            )
        except ValueError as exc:
            raise ValueError(f"{filename}: {exc}") from exc

    if "source" in meta and meta.get("source") not in (None, ""):
        source = _require_choice(
            filename, "source", meta.get("source"), ALLOWED_LEAD_SOURCES
        )
        if source:
            fields["source"] = source

    raw_demo = meta.get("demo_booking")
    if raw_demo not in (None, ""):
        if not isinstance(raw_demo, dict):
            raise ValueError(f"{filename}: demo_booking must be an object")
        from apps.leads.services.demo_booking_create import (
            parse_iso_datetime,
        )

        if raw_demo.get("start_time") in (None, "") or raw_demo.get("end_time") in (
            None,
            "",
        ):
            raise ValueError(
                f"{filename}: demo_booking requires start_time and end_time"
            )
        start_time = parse_iso_datetime(raw_demo.get("start_time"))
        end_time = parse_iso_datetime(raw_demo.get("end_time"))
        if start_time is None or end_time is None:
            raise ValueError(
                f"{filename}: demo_booking start_time/end_time must be ISO 8601"
            )
        if end_time <= start_time:
            raise ValueError(
                f"{filename}: demo_booking end_time must be after start_time"
            )
        # Persist normalized schedule; overlap is checked when the lead is created.
        fields["demo_booking"] = {
            **raw_demo,
            "start_time": start_time.isoformat(),
            "end_time": end_time.isoformat(),
            "mode": raw_demo.get("mode") or "virtual",
            "source": raw_demo.get("source") or "manual",
        }

    return notes, event_interest_level, fields


def _maybe_json_load(key: str, value: Any) -> Any:
    if not isinstance(value, str):
        return value
    stripped = value.strip()
    if not stripped:
        return value
    if key not in JSON_CAPTURE_KEYS:
        return value
    if stripped[0] not in "{[":
        return value
    try:
        return json.loads(stripped)
    except ValueError as exc:
        raise ValueError(f"{key} must be valid JSON") from exc


def coerce_multipart_capture_meta(data) -> dict[str, Any]:
    """
    Pull capture fields from multipart request.data (QueryDict / dict).
    JSON-parses interested_in and demo_booking when sent as strings.
    """
    if data is None:
        return {}
    meta: dict[str, Any] = {}
    for key in CAPTURE_META_KEYS:
        if key not in data:
            continue
        value = data.get(key)
        value = _maybe_json_load(key, value)
        if key == "decision_maker" and not isinstance(value, bool):
            text = str(value or "").strip().lower()
            if text in ("1", "true", "yes"):
                value = True
            elif text in ("0", "false", "no"):
                value = False
        meta[key] = value
    return meta


def apply_capture_annotations_to_lead(
    lead: Lead,
    *,
    notes: str = "",
    event_interest_level: Optional[str] = None,
    capture_fields: Optional[dict[str, Any]] = None,
    fill_empty_only: bool = False,
) -> None:
    """
    Apply optional scan annotations onto a lead after create/recapture.

    Notes: set when empty; append when both are set (never wipe existing).
    Choice/scalars: overwrite unless fill_empty_only (then only when empty).
    interested_in: set when empty; on recapture, union unique values.
    """
    from apps.leads.services.lead_qualification import (
        normalize_interested_in,
        sync_decision_maker_from_role,
    )

    update_fields: list[str] = []
    notes = (notes or "").strip()
    if notes:
        from apps.leads.services.lead_notes import add_lead_note

        existing = (lead.notes or "").strip()
        if not existing or notes not in existing:
            add_lead_note(
                lead=lead,
                body=notes,
                created_by=None,
                sync_legacy=True,
            )

    if event_interest_level:
        level = str(event_interest_level).strip().lower()
        if level in ALLOWED_INTEREST_LEVELS:
            current = (lead.event_interest_level or "").strip()
            if current != level and (not fill_empty_only or not current):
                lead.event_interest_level = level
                update_fields.append("event_interest_level")

    fields = {
        k: v
        for k, v in (capture_fields or {}).items()
        if k in CAPTURE_FIELD_KEYS and v is not None and v != ""
    }

    if "interested_in" in fields:
        incoming = normalize_interested_in(fields["interested_in"])
        current = normalize_interested_in(getattr(lead, "interested_in", None))
        if not current:
            if incoming:
                lead.interested_in = incoming
                update_fields.append("interested_in")
        else:
            # Union so new booth interests are not lost on create or recapture.
            merged = list(current)
            changed = False
            for slug in incoming:
                if slug not in merged:
                    merged.append(slug)
                    changed = True
            if changed:
                lead.interested_in = merged
                update_fields.append("interested_in")

    scalar_nullable = (
        "purchase_timeline",
        "deal_budget_range",
        "company_size",
        "customer_type",
        "meeting_intent",
    )
    for key in scalar_nullable:
        if key not in fields:
            continue
        value = fields[key]
        current = getattr(lead, key, None)
        if fill_empty_only and not _is_empty(current):
            continue
        if current != value:
            setattr(lead, key, value)
            update_fields.append(key)

    for key in (
        "preferred_contact_method",
        "next_action",
        "detailed_next_action",
        "follow_up_reminder",
        "decision_role",
    ):
        if key not in fields:
            continue
        value = fields[key]
        current = getattr(lead, key, None) or ""
        if fill_empty_only and not _is_empty(current):
            continue
        if str(current) != str(value):
            setattr(lead, key, value)
            update_fields.append(key)
            if key == "decision_role":
                lead.decision_maker = sync_decision_maker_from_role(str(value))
                update_fields.append("decision_maker")

    if "decision_maker" in fields and "decision_role" not in fields:
        flag = bool(fields["decision_maker"])
        if (not fill_empty_only or not lead.decision_maker) and lead.decision_maker != flag:
            lead.decision_maker = flag
            update_fields.append("decision_maker")
            if flag and not (lead.decision_role or "").strip():
                lead.decision_role = "decision_maker"
                update_fields.append("decision_role")

    if "next_follow_up_date" in fields:
        from datetime import datetime, time

        from django.utils.dateparse import parse_date, parse_datetime

        raw_dt = fields["next_follow_up_date"]
        if hasattr(raw_dt, "isoformat") and not isinstance(raw_dt, str):
            parsed = raw_dt
        else:
            text = str(raw_dt).strip()
            parsed = parse_datetime(text)
            if parsed is None:
                day = parse_date(text)
                if day is not None:
                    naive = datetime.combine(day, time.min)
                    parsed = (
                        timezone.make_aware(naive)
                        if timezone.is_naive(naive)
                        else naive
                    )
        if parsed is not None:
            current = lead.next_follow_up_date
            if not fill_empty_only or current is None:
                if current != parsed:
                    lead.next_follow_up_date = parsed
                    update_fields.append("next_follow_up_date")

    if "assigned_to_id" in fields:
        assignee_id = str(fields["assigned_to_id"]).strip()
        if assignee_id:
            current_id = str(lead.assigned_to_id or "")
            if not fill_empty_only or not current_id:
                if current_id != assignee_id:
                    lead.assigned_to_id = assignee_id
                    update_fields.append("assigned_to_id")

    if "status" in fields:
        status_slug = str(fields["status"]).strip().lower()
        if status_slug:
            current_status = (lead.status or "").strip()
            if not fill_empty_only or not current_status:
                if current_status != status_slug:
                    lead.status = status_slug
                    update_fields.append("status")

    if "consent_given" in fields:
        flag = bool(fields["consent_given"])
        # Only promote to True on fill_empty_only; never revoke consent on recapture.
        if flag and not lead.consent_given:
            lead.consent_given = True
            update_fields.append("consent_given")
            if lead.consent_at is None:
                lead.consent_at = timezone.now()
                update_fields.append("consent_at")
        elif not fill_empty_only and lead.consent_given != flag:
            lead.consent_given = flag
            update_fields.append("consent_given")
            if flag and lead.consent_at is None:
                lead.consent_at = timezone.now()
                update_fields.append("consent_at")

    if update_fields:
        # De-dupe while preserving order
        seen: set[str] = set()
        ordered = []
        for f in update_fields:
            if f not in seen:
                seen.add(f)
                ordered.append(f)
        lead.save(update_fields=[*ordered, "updated_at"])


def _public_s3_url(bucket: str, key: str) -> str:
    region = os.getenv("AWS_REGION", "us-east-1")
    return f"https://{bucket}.s3.{region}.amazonaws.com/{key}"


def _s3_bucket() -> Optional[str]:
    return os.getenv("AWS_S3_BUCKET_NAME") or getattr(
        settings, "AWS_S3_BUCKET_NAME", None
    )


def _ext_for_content_type(content_type: str, filename: str = "") -> str:
    ct = (content_type or "").lower()
    if ct in ("image/png",):
        return ".png"
    if ct in ("image/jpeg", "image/jpg"):
        return ".jpg"
    _, ext = os.path.splitext(filename or "")
    if ext.lower() in (".jpg", ".jpeg", ".png"):
        return ext.lower() if ext.lower() != ".jpeg" else ".jpg"
    return ".jpg"


def upload_card_image_bytes(
    *,
    workspace_id,
    document_bytes: bytes,
    content_type: str,
    filename: str = "",
    lead_id=None,
    group_id: str = "general",
) -> str:
    """
    Upload card image bytes to S3. When lead_id is None, stores under a staging path.
    Returns s3_key.
    """
    bucket = _s3_bucket()
    if not bucket:
        raise ValueError("AWS_S3_BUCKET_NAME not configured")

    ext = _ext_for_content_type(content_type, filename)
    unique_name = f"{uuid.uuid4()}{ext}"
    if lead_id:
        storage_path = f"lead/{lead_id}"
    else:
        storage_path = "lead-card-scans"
    s3_key = (
        f"mathiverse/{workspace_id}/{storage_path}/attachments/{group_id}/{unique_name}"
    )
    get_s3_client().put_object(
        Bucket=bucket,
        Key=s3_key,
        Body=BytesIO(document_bytes),
        ContentType=content_type if content_type in ALLOWED_CONTENT_TYPES else "image/jpeg",
    )
    return s3_key


def get_or_create_business_cards_group(lead: Lead, *, user=None) -> LeadAssetGroup:
    group = (
        LeadAssetGroup.objects.filter(lead=lead, name=BUSINESS_CARDS_GROUP_NAME)
        .order_by("created_at")
        .first()
    )
    if group:
        return group
    return LeadAssetGroup.objects.create(
        lead=lead,
        name=BUSINESS_CARDS_GROUP_NAME,
        description="Scanned business cards and badges",
        created_by=user,
    )


def attach_card_image_to_lead(
    lead: Lead,
    *,
    document_bytes: bytes | None = None,
    s3_key: str = "",
    content_type: str = "image/jpeg",
    filename: str = "business-card.jpg",
    file_size: int | None = None,
    user=None,
) -> Attachment:
    """
    Create a lead Attachment for a scanned card image under the Business cards folder.
    Uploads bytes when s3_key is empty; optionally copies staging key bytes into lead path.
    """
    workspace_id = lead.workspace_id
    if not workspace_id:
        raise ValueError("Lead has no workspace")

    group = get_or_create_business_cards_group(lead, user=user)
    resolved_name = (filename or "business-card.jpg")[:255]
    size = file_size
    key = (s3_key or "").strip()

    if document_bytes is not None:
        size = size or len(document_bytes)
        key = upload_card_image_bytes(
            workspace_id=workspace_id,
            document_bytes=document_bytes,
            content_type=content_type,
            filename=resolved_name,
            lead_id=lead.id,
            group_id=str(group.id),
        )
    elif key and any(marker in key for marker in STAGING_KEY_MARKERS):
        # Re-upload under the lead path so assets live with the lead.
        bucket = _s3_bucket()
        if not bucket:
            raise ValueError("AWS_S3_BUCKET_NAME not configured")
        obj = get_s3_client().get_object(Bucket=bucket, Key=key)
        body = obj["Body"].read()
        size = size or len(body)
        key = upload_card_image_bytes(
            workspace_id=workspace_id,
            document_bytes=body,
            content_type=content_type,
            filename=resolved_name,
            lead_id=lead.id,
            group_id=str(group.id),
        )
    elif not key:
        raise ValueError("document_bytes or s3_key is required")

    bucket = _s3_bucket()
    preview = _public_s3_url(bucket, key) if bucket and key else None
    _, ext = os.path.splitext(resolved_name)
    extension = (ext or ".jpg").lower().replace(".", "") or "jpg"

    return Attachment.objects.create(
        workspace_id=workspace_id,
        module="lead",
        module_id=str(lead.id),
        mime_type=content_type or "image/jpeg",
        type="image",
        extension_type=extension,
        file_name=resolved_name,
        file_size=size,
        preview_url=preview,
        s3_key=key,
        lead_asset_group=group,
        created_by=user,
    )


def resolve_capture_source(capture_fields: Optional[dict[str, Any]] = None) -> str:
    """Prefer client-provided source (e.g. business_card); default to OCR."""
    raw = (capture_fields or {}).get("source")
    if raw in (None, ""):
        return SOURCE_OCR
    slug = str(raw).strip().lower()
    if slug in ALLOWED_LEAD_SOURCES:
        return slug
    return SOURCE_OCR


def scan_first_name(fields: dict[str, Any]) -> str:
    """First name for the lead identity; falls back to the first word of the
    display name when OCR read only a full name."""
    first = clean_identity_value(fields.get("first_name"))
    if first:
        return first
    return clean_identity_value(fields.get("display_name")).split(" ")[0][:150]


def extracted_to_lead_fields(extracted: dict) -> dict[str, Any]:
    """Map OCR extracted dict to lead create/recapture fields."""
    extracted = extracted or {}
    email = normalize_lead_email(extracted.get("email") or "")
    first = (extracted.get("first_name") or "").strip()[:150]
    last = (extracted.get("last_name") or "").strip()[:150]
    display = (extracted.get("display_name") or "").strip()[:300]
    if not display and (first or last):
        display = f"{first} {last}".strip()

    website = extracted.get("website") or ""
    if website:
        website = normalize_lead_website(website) or ""

    extras = extras_for_lead(extracted)

    fields: dict[str, Any] = {
        "source": SOURCE_OCR,
        "first_name": first,
        "last_name": last,
        "display_name": display,
        "company": (extracted.get("company") or "").strip()[:255],
        "job_title": (extracted.get("job_title") or "").strip()[:150],
        "email": email,
        "phone": (extracted.get("phone") or "").strip()[:50],
        "website": website[:255] if website else "",
        "additional_emails": extras.get("additional_emails") or [],
        "additional_phones": extras.get("additional_phones") or [],
        "address": (extras.get("address") or "")[:2000],
        "city": (extras.get("city") or "")[:100],
        "state": (extras.get("state") or "")[:100],
        "country": (extras.get("country") or "")[:100],
    }
    return fields


def _apply_contact_extras(lead: Lead, fields: dict[str, Any], *, fill_empty_only: bool) -> None:
    """Persist additional emails/phones/address; never overwrite primary when set."""
    update_fields: list[str] = []

    incoming_emails = fields.get("additional_emails") or []
    incoming_phones = fields.get("additional_phones") or []
    if incoming_emails or lead.additional_emails:
        merged_emails = merge_additional_list(
            lead.additional_emails if fill_empty_only else [],
            incoming_emails,
            key_fn=lambda e: (e.get("value") or "").strip().lower(),
        )
        # Drop primary email from extras if present
        primary = (lead.email or fields.get("email") or "").strip().lower()
        merged_emails = [
            e for e in merged_emails if (e.get("value") or "").strip().lower() != primary
        ]
        if merged_emails != (lead.additional_emails or []):
            lead.additional_emails = merged_emails
            update_fields.append("additional_emails")

    if incoming_phones or lead.additional_phones:
        primary_digs = digits_only(lead.phone or fields.get("phone") or "")

        def _phone_key(p: dict) -> str:
            return digits_only(p.get("value") or "")

        merged_phones = merge_additional_list(
            lead.additional_phones if fill_empty_only else [],
            incoming_phones,
            key_fn=_phone_key,
        )
        if primary_digs:
            merged_phones = [
                p for p in merged_phones if digits_only(p.get("value") or "") != primary_digs
            ]
        if merged_phones != (lead.additional_phones or []):
            lead.additional_phones = merged_phones
            update_fields.append("additional_phones")

    for geo_key in ("address", "city", "state", "country"):
        incoming = (fields.get(geo_key) or "").strip()
        if not incoming:
            continue
        current = (getattr(lead, geo_key, None) or "").strip()
        if fill_empty_only and current:
            continue
        if incoming != current:
            setattr(lead, geo_key, incoming)
            update_fields.append(geo_key)

    if update_fields:
        lead.save(update_fields=[*update_fields, "updated_at"])


def _fill_empty_only(lead: Lead, incoming: dict[str, Any]) -> dict[str, Any]:
    """Preserve existing non-empty lead fields; only fill blanks from OCR."""
    filtered: dict[str, Any] = {}
    # Handled separately by _apply_contact_extras (merge lists / fill address).
    extras_only = {"additional_emails", "additional_phones", "address"}
    geo_fill = {"city", "state", "country"}
    for key, value in incoming.items():
        if key in extras_only:
            filtered[key] = value
            continue
        if key in geo_fill or key in MERGE_SCALAR_FIELDS:
            if _is_empty(value):
                continue
            if not _is_empty(getattr(lead, key, None)):
                continue
            filtered[key] = value
        else:
            filtered[key] = value
    return filtered


def create_or_recapture_from_extracted(
    *,
    workspace_id,
    event,
    extracted: dict,
    user,
    enrich: bool = False,
    notes: str = "",
    event_interest_level: Optional[str] = None,
    capture_fields: Optional[dict[str, Any]] = None,
) -> tuple[Lead, str]:
    """
    Create or recapture a lead from OCR fields.
    Returns (lead, outcome) where outcome is 'created' or 'recaptured'.

    Company is required (ValueError(SCAN_COMPANY_REQUIRED) without it); email
    is optional. The lead is matched on name (display name, else first + last)
    + Company. Email-less
    captures are marked provisional (needs_email) and enriched later.
    """
    from apps.leads.services.lead_provisional import (
        create_provisional_person,
        lead_needs_email,
        mark_lead_needs_email,
    )
    from apps.leads.services.person_identity import resolve_person_for_new_lead

    fields = extracted_to_lead_fields(extracted)
    fields["company"] = clean_identity_value(fields.get("company"))[:150]
    if not fields["company"]:
        raise ValueError(SCAN_COMPANY_REQUIRED)
    first_name = scan_first_name(fields)
    if first_name:
        fields["first_name"] = first_name
    fields["display_name"] = clean_identity_value(fields.get("display_name"))[:300]
    identity_name = lead_identity_name(
        fields["display_name"], first_name, fields.get("last_name")
    )
    email = fields.get("email") or ""
    provisional = not email

    with transaction.atomic():
        # Held to commit: concurrent scans of one card make one lead.
        lock_lead_identity(workspace_id, identity_name, fields["company"])

        existing = find_duplicate_lead(
            workspace_id,
            name=identity_name,
            company=fields["company"],
            email=email,
            event_id=event.id if event else None,
        )
        if existing:
            person = existing.person
        elif provisional:
            person = create_provisional_person(fields=fields)
        else:
            person = resolve_person_for_new_lead(
                email=email,
                first_name=first_name,
                last_name=fields.get("last_name") or "",
                display_name=fields.get("display_name") or "",
                company=fields["company"],
                job_title=fields.get("job_title") or "",
                phone=fields.get("phone") or "",
            )

        lead_source = resolve_capture_source(capture_fields)

        if existing:
            incoming = _fill_empty_only(existing, fields)
            if event and not existing.event_id:
                incoming["event"] = event
                incoming["event_name"] = event.name or ""
                incoming["event_date"] = event.start_date
            lead = recapture_lead(
                existing,
                incoming_data=incoming,
                user=user,
                source=lead_source,
            )
            _apply_contact_extras(lead, fields, fill_empty_only=True)
            apply_capture_annotations_to_lead(
                lead,
                notes=notes,
                event_interest_level=event_interest_level,
                capture_fields=capture_fields,
                fill_empty_only=True,
            )
            outcome = LeadCardScanItem.Outcome.RECAPTURED
        else:
            from apps.leads.services.lead_status_service import (
                get_default_status_slug,
                validate_lead_status_slug,
            )

            # Model default is "qualified"; match manual create → workspace default.
            raw_status = (capture_fields or {}).get("status")
            if raw_status not in (None, ""):
                try:
                    lead_status = validate_lead_status_slug(
                        workspace_id, str(raw_status)
                    )
                except ValueError:
                    lead_status = get_default_status_slug(workspace_id)
            else:
                lead_status = get_default_status_slug(workspace_id)

            from apps.billing.entitlements import assert_contacts
            from apps.workspaces.models import Workspace

            workspace = Workspace.objects.filter(pk=workspace_id).first()
            if workspace:
                assert_contacts(workspace, delta=1)

            lead = Lead.objects.create(
                workspace_id=workspace_id,
                workspace_assignment_source="explicit",
                person=person,
                event=event,
                event_name=(event.name if event else "") or "",
                event_date=event.start_date if event else None,
                captured_by=user,
                source=lead_source,
                status=lead_status,
                email=email or None,
                first_name=fields.get("first_name") or "",
                last_name=fields.get("last_name") or "",
                display_name=fields.get("display_name") or "",
                company=fields.get("company") or "",
                job_title=fields.get("job_title") or "",
                phone=fields.get("phone") or "",
                website=fields.get("website") or "",
                additional_emails=fields.get("additional_emails") or [],
                additional_phones=fields.get("additional_phones") or [],
                address=fields.get("address") or "",
                city=fields.get("city") or "",
                state=fields.get("state") or "",
                country=fields.get("country") or "",
            )
            if provisional:
                mark_lead_needs_email(lead)
            apply_capture_annotations_to_lead(
                lead,
                notes=notes,
                event_interest_level=event_interest_level,
                capture_fields=capture_fields,
                fill_empty_only=False,
            )
            try:
                from apps.leads.models.activity import LeadActivity
                from apps.leads.services.lead_event_attendance import (
                    log_lead_event_attendance,
                )

                details = (
                    "Lead created via scanning event badge (no email — provisional)"
                    if provisional
                    else "Lead created via scanning event badge"
                )
                LeadActivity.objects.create(
                    lead=lead,
                    user=user,
                    action="lead_created",
                    details=details,
                )
                log_lead_event_attendance(lead, user=user)
            except Exception:
                logger.exception("Failed to log lead creation for scan %s", lead.id)
            outcome = LeadCardScanItem.Outcome.CREATED

    # Fill person primary_phone if empty
    try:
        if fields.get("phone") and not (person.primary_phone or "").strip():
            person.primary_phone = fields["phone"][:50]
            person.save(update_fields=["primary_phone", "updated_at"])
    except Exception:
        logger.exception("Failed to set person primary_phone for %s", person.id)

    # Always try enrichment for provisional leads so we can discover email later.
    should_enrich = enrich or lead_needs_email(lead)
    _post_create_hooks(lead, enrich=should_enrich)

    demo_payload = (capture_fields or {}).get("demo_booking")
    if isinstance(demo_payload, dict) and demo_payload:
        _attach_demo_booking_from_capture(
            lead,
            demo_payload=demo_payload,
            user=user,
            workspace_id=workspace_id,
        )

    return lead, outcome


def _attach_demo_booking_from_capture(
    lead: Lead,
    *,
    demo_payload: dict,
    user,
    workspace_id,
) -> None:
    """Optional nested demo on OCR/quick-save; never raises to the scan pipeline."""
    from apps.leads.services.demo_booking_create import (
        DemoBookingCreateError,
        create_demo_booking_for_lead,
    )
    from apps.workspaces.models import Workspace

    workspace = Workspace.objects.filter(pk=workspace_id).first()
    if not workspace:
        logger.warning(
            "Skipping OCR demo_booking for lead %s: workspace %s not found",
            lead.id,
            workspace_id,
        )
        return
    try:
        create_demo_booking_for_lead(
            workspace=workspace,
            lead=lead,
            user=user,
            payload=demo_payload,
            preserve_lead_source=True,
        )
    except DemoBookingCreateError as exc:
        logger.warning(
            "OCR demo_booking skipped for lead %s: %s",
            lead.id,
            exc.payload,
        )
    except Exception:
        logger.exception(
            "Unexpected failure creating OCR demo_booking for lead %s", lead.id
        )


def _post_create_hooks(lead: Lead, *, enrich: bool) -> None:
    try:
        from apps.leads.services.attribution import apply_attribution_and_save
        from apps.leads.services.lifecycle import promote_from_lead

        apply_attribution_and_save(lead, created=True)
        promote_from_lead(lead, source="event")
    except Exception:
        logger.exception("Failed attribution/lifecycle for scanned lead %s", lead.id)

    try:
        from apps.leads.services.lead_scoring import recompute_and_persist_lead_scores

        recompute_and_persist_lead_scores(
            lead,
            workspace=lead.workspace,
            event=lead.event,
        )
    except Exception:
        logger.exception("Failed scoring for scanned lead %s", lead.id)

    if not enrich:
        return

    try:
        from apps.leads.tasks import enrich_lead_full_async

        enrich_lead_full_async.delay(str(lead.id))
    except Exception:
        logger.exception("Failed to enqueue enrichment for lead %s", lead.id)


def validate_upload_file(file_obj) -> tuple[bytes, str, str]:
    """Return (bytes, content_type, filename). Raises ValueError on invalid input."""
    content_type = (getattr(file_obj, "content_type", "") or "").lower()
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise ValueError("Only JPEG or PNG images are supported")
    filename = getattr(file_obj, "name", "") or "card.jpg"
    try:
        document_bytes = file_obj.read()
    except Exception as exc:
        raise ValueError(f"Failed to read file: {exc}") from exc
    if not document_bytes:
        raise ValueError("Empty image file")
    if len(document_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("File too large. Maximum 5 MB for OCR.")
    return document_bytes, content_type, filename


def create_quick_lead(
    *,
    workspace,
    event,
    user,
    file_obj,
    request_data=None,
    enrich: bool = False,
) -> dict[str, Any]:
    """
    Sync single-card scan: OCR → create/recapture lead → attach image.
    Returns lead, outcome, extracted, confidence, method, attachment.
    Raises ValueError for invalid uploads, capture fields, or no identity.
    """
    from apps.billing.services.credits.context import credits_scope
    from apps.leads.services.lead_provisional import has_ocr_identity, lead_needs_email

    document_bytes, content_type, filename = validate_upload_file(file_obj)
    meta = coerce_multipart_capture_meta(request_data)
    notes, event_interest_level, capture_fields = parse_item_capture_annotations(
        meta,
        filename=filename,
        workspace_id=workspace.id,
    )

    from apps.billing.entitlements import PlanGateError
    from apps.billing.services.scans import (
        authorize_ocr_scan,
        precheck_ocr_scan,
        settle_ocr_scan,
        should_auto_enrich_scan,
    )

    precheck_ocr_scan(workspace)

    service = LeadOcrService()
    ocr_ref = str(uuid.uuid4())
    with credits_scope(
        workspace_id=workspace.id,
        user_id=getattr(user, "id", None),
        feature="lead_ocr",
        reference_type="quick_lead",
        reference_id=ocr_ref,
    ):
        extracted, confidence, method = service.extract_from_bytes(
            document_bytes,
            content_type=content_type or "image/jpeg",
        )

    email = normalize_lead_email((extracted or {}).get("email") or "")
    if not email and not has_ocr_identity(extracted_to_lead_fields(extracted or {})):
        raise ValueError("No email or usable contact details found on card")

    # Card vs badge is only known after OCR: check it before saving the lead.
    authorize_ocr_scan(workspace, extracted)

    lead, outcome = create_or_recapture_from_extracted(
        workspace_id=workspace.id,
        event=event,
        extracted=extracted or {},
        user=user,
        enrich=enrich or should_auto_enrich_scan(workspace, extracted),
        notes=notes,
        event_interest_level=event_interest_level,
        capture_fields=capture_fields,
    )

    try:
        settle_ocr_scan(
            workspace=workspace,
            user=user,
            extracted=extracted,
            reference_type="quick_lead",
            reference_id=str(lead.id),
        )
    except PlanGateError as exc:
        raise ValueError(exc.message) from exc

    attachment = None
    try:
        attachment = attach_card_image_to_lead(
            lead,
            document_bytes=document_bytes,
            content_type=content_type,
            filename=filename,
            user=user,
        )
    except Exception:
        logger.exception("Failed to attach card image for quick-lead %s", lead.id)

    lead.refresh_from_db()
    return {
        "lead": lead,
        "outcome": outcome,
        "extracted": extracted or {},
        "confidence": confidence,
        "method": method,
        "attachment": attachment,
        "needs_email": lead_needs_email(lead),
    }


def reserve_card_scan_s3_key(
    *,
    workspace_id,
    content_type: str,
    filename: str = "",
) -> str:
    """Allocate a staging S3 key for a client-side presigned PUT."""
    ext = _ext_for_content_type(content_type, filename)
    unique_name = f"{uuid.uuid4()}{ext}"
    return (
        f"mathiverse/{workspace_id}/lead-card-scans/attachments/general/{unique_name}"
    )


def generate_card_scan_presigned_put(
    *,
    s3_key: str,
    content_type: str,
    expires_in: int = 3600,
) -> dict[str, str]:
    bucket = _s3_bucket()
    if not bucket:
        raise ValueError("AWS_S3_BUCKET_NAME not configured")
    region = os.getenv("AWS_REGION", "us-east-1")
    resolved_ct = (
        content_type if content_type in ALLOWED_CONTENT_TYPES else "image/jpeg"
    )
    url = get_s3_client().generate_presigned_url(
        "put_object",
        Params={
            "Bucket": bucket,
            "Key": s3_key,
            "ContentType": resolved_ct,
        },
        ExpiresIn=expires_in,
    )
    return {
        "upload_url": url,
        "s3_key": s3_key,
        "content_type": resolved_ct,
        "public_url": _public_s3_url(bucket, s3_key),
    }


def _s3_object_exists(s3_key: str) -> bool:
    bucket = _s3_bucket()
    if not bucket or not s3_key:
        return False
    try:
        get_s3_client().head_object(Bucket=bucket, Key=s3_key)
        return True
    except Exception:
        return False


def create_batch_for_presign(
    *,
    workspace,
    event,
    user,
    files_meta: list[dict[str, Any]],
    enrich: bool = False,
) -> tuple[LeadCardScanBatch, list[dict[str, Any]]]:
    """
    Create a batch + items with reserved S3 keys and presigned PUT URLs.
    Client uploads directly to S3, then calls start_presigned_batch.
    files_meta items: {filename, content_type, file_size?, notes?,
    event_interest_level?, plus optional lead-create qualification/follow-up keys}
    """
    if not files_meta:
        raise ValueError("At least one image is required")
    if len(files_meta) > MAX_BATCH_IMAGES:
        raise ValueError(f"Maximum {MAX_BATCH_IMAGES} images per batch")
    if not _s3_bucket():
        raise ValueError("AWS_S3_BUCKET_NAME not configured")

    uploads: list[dict[str, Any]] = []
    batch = LeadCardScanBatch.objects.create(
        workspace=workspace,
        event=event,
        enrich=bool(enrich),
        created_by=user,
        status=LeadCardScanBatch.Status.PENDING,
        stats={
            "total": 0,
            "awaiting_upload": 0,
            "pending": 0,
            "processing": 0,
            "completed": 0,
            "failed": 0,
            "skipped": 0,
            "created": 0,
            "recaptured": 0,
        },
    )

    for meta in files_meta:
        filename = str(meta.get("filename") or meta.get("file_name") or "card.jpg")
        content_type = str(
            meta.get("content_type") or meta.get("file_type") or ""
        ).lower()
        if content_type not in ALLOWED_CONTENT_TYPES:
            raise ValueError(
                f"{filename}: Only JPEG or PNG images are supported"
            )
        try:
            file_size = int(meta["file_size"]) if meta.get("file_size") is not None else None
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{filename}: invalid file_size") from exc
        if file_size is not None and file_size > MAX_IMAGE_BYTES:
            raise ValueError(f"{filename}: File too large. Maximum 5 MB for OCR.")

        notes, event_interest_level, capture_fields = parse_item_capture_annotations(
            meta, filename=filename, workspace_id=workspace.id
        )

        s3_key = reserve_card_scan_s3_key(
            workspace_id=workspace.id,
            content_type=content_type,
            filename=filename,
        )
        item = LeadCardScanItem.objects.create(
            batch=batch,
            status=LeadCardScanItem.Status.AWAITING_UPLOAD,
            original_filename=filename[:255],
            content_type=content_type,
            file_size=file_size,
            s3_key=s3_key,
            notes=notes,
            event_interest_level=event_interest_level,
            capture_fields=capture_fields,
        )
        signed = generate_card_scan_presigned_put(
            s3_key=s3_key,
            content_type=content_type,
        )
        uploads.append(
            {
                "item_id": str(item.id),
                "filename": filename,
                **signed,
            }
        )

    refresh_batch_stats(batch)
    return batch, uploads


def start_presigned_batch(batch: LeadCardScanBatch) -> LeadCardScanBatch:
    """
    After client PUTs finish: verify objects, flip awaiting_upload → pending, enqueue OCR.

    Idempotent: terminal batches and already-processing batches (no new uploads) are no-ops.
    """
    if batch.status in _TERMINAL_BATCH_STATUSES:
        return batch

    awaiting = list(
        batch.items.filter(status=LeadCardScanItem.Status.AWAITING_UPLOAD)
    )
    if not awaiting:
        # Already started — do not re-enqueue pending/processing items.
        if batch.status == LeadCardScanBatch.Status.PROCESSING:
            return batch
        if batch.items.filter(status=LeadCardScanItem.Status.PENDING).exists():
            refresh_batch_stats(batch)
            enqueue_batch_items(batch)
            batch.refresh_from_db()
            return batch
        if batch.items.exists():
            refresh_batch_stats(batch)
            return batch
        raise ValueError("No items ready to process")

    for item in awaiting:
        if not item.s3_key or not _s3_object_exists(item.s3_key):
            item.status = LeadCardScanItem.Status.FAILED
            item.outcome = LeadCardScanItem.Outcome.FAILED
            item.error_message = "Upload missing or incomplete in storage"
            item.save(
                update_fields=["status", "outcome", "error_message", "updated_at"]
            )
            continue
        item.status = LeadCardScanItem.Status.PENDING
        item.error_message = ""
        item.save(update_fields=["status", "error_message", "updated_at"])

    refresh_batch_stats(batch)
    enqueue_batch_items(batch)
    batch.refresh_from_db()
    return batch


def create_batch_from_uploads(
    *,
    workspace,
    event,
    user,
    files: Iterable,
    enrich: bool = False,
) -> LeadCardScanBatch:
    file_list = list(files)
    if not file_list:
        raise ValueError("At least one image is required")
    if len(file_list) > MAX_BATCH_IMAGES:
        raise ValueError(f"Maximum {MAX_BATCH_IMAGES} images per batch")

    batch = LeadCardScanBatch.objects.create(
        workspace=workspace,
        event=event,
        enrich=bool(enrich),
        created_by=user,
        status=LeadCardScanBatch.Status.PENDING,
        stats={
            "total": 0,
            "pending": 0,
            "processing": 0,
            "completed": 0,
            "failed": 0,
            "skipped": 0,
            "created": 0,
            "recaptured": 0,
        },
    )

    items: list[LeadCardScanItem] = []
    for file_obj in file_list:
        document_bytes, content_type, filename = validate_upload_file(file_obj)
        try:
            s3_key = upload_card_image_bytes(
                workspace_id=workspace.id,
                document_bytes=document_bytes,
                content_type=content_type,
                filename=filename,
            )
        except Exception as exc:
            logger.exception("Failed to upload scan image for batch %s", batch.id)
            item = LeadCardScanItem.objects.create(
                batch=batch,
                status=LeadCardScanItem.Status.FAILED,
                outcome=LeadCardScanItem.Outcome.FAILED,
                original_filename=filename[:255],
                content_type=content_type,
                file_size=len(document_bytes),
                error_message=f"Upload failed: {exc}",
            )
            items.append(item)
            continue

        item = LeadCardScanItem.objects.create(
            batch=batch,
            status=LeadCardScanItem.Status.PENDING,
            original_filename=filename[:255],
            content_type=content_type,
            file_size=len(document_bytes),
            s3_key=s3_key,
        )
        items.append(item)

    refresh_batch_stats(batch)
    return batch


def enqueue_batch_items(batch: LeadCardScanBatch) -> dict:
    """Queue Celery tasks per item; fall back to daemon threads if broker unavailable."""
    import threading

    from django.conf import settings

    from apps.leads.tasks import process_lead_card_scan_item

    batch.status = LeadCardScanBatch.Status.PROCESSING
    batch.save(update_fields=["status", "updated_at"])

    pending_ids = [
        str(item_id)
        for item_id in batch.items.filter(
            status=LeadCardScanItem.Status.PENDING
        ).values_list("id", flat=True)
    ]
    if not pending_ids:
        refresh_batch_stats(batch)
        return {"queued": 0, "mode": "none"}

    use_celery = not getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False)
    if use_celery:
        try:
            for item_id in pending_ids:
                process_lead_card_scan_item.delay(item_id)
            return {"queued": len(pending_ids), "mode": "celery"}
        except Exception:
            logger.exception(
                "Celery enqueue failed for batch %s; falling back to threads",
                batch.id,
            )

    # Eager mode: run inline so API tests / local without workers still complete.
    if getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False):
        for item_id in pending_ids:
            process_lead_card_scan_item(item_id)
        return {"queued": len(pending_ids), "mode": "eager"}

    def _run(item_id: str):
        from django.db import close_old_connections

        close_old_connections()
        try:
            process_lead_card_scan_item(item_id)
        finally:
            close_old_connections()

    for item_id in pending_ids:
        threading.Thread(
            target=_run,
            args=(item_id,),
            name=f"card-scan-{item_id}",
            daemon=True,
        ).start()
    return {"queued": len(pending_ids), "mode": "thread"}


def download_item_bytes(item: LeadCardScanItem) -> bytes:
    if not item.s3_key:
        raise ValueError("Item has no s3_key")
    bucket = _s3_bucket()
    if not bucket:
        raise ValueError("AWS_S3_BUCKET_NAME not configured")
    obj = get_s3_client().get_object(Bucket=bucket, Key=item.s3_key)
    return obj["Body"].read()


def process_scan_item(item_id) -> dict[str, Any]:
    """OCR one scan item, create/recapture lead, attach card image."""
    try:
        item = LeadCardScanItem.objects.select_related(
            "batch",
            "batch__workspace",
            "batch__event",
            "batch__created_by",
        ).get(id=item_id)
    except LeadCardScanItem.DoesNotExist:
        return {"item_id": str(item_id), "status": "failed", "reason": "not_found"}

    if item.status in (
        LeadCardScanItem.Status.COMPLETED,
        LeadCardScanItem.Status.SKIPPED,
        LeadCardScanItem.Status.AWAITING_UPLOAD,
    ):
        return {"item_id": str(item.id), "status": item.status, "skipped": True}

    item.status = LeadCardScanItem.Status.PROCESSING
    item.error_message = ""
    item.save(update_fields=["status", "error_message", "updated_at"])
    refresh_batch_stats(item.batch)

    from apps.billing.entitlements import PlanGateError
    from apps.billing.services.credits.context import credits_scope
    from apps.billing.services.scans import (
        precheck_ocr_scan,
        settle_ocr_scan,
        should_auto_enrich_scan,
    )

    workspace = item.batch.workspace
    try:
        precheck_ocr_scan(workspace)
    except PlanGateError as exc:
        item.status = LeadCardScanItem.Status.FAILED
        item.outcome = LeadCardScanItem.Outcome.FAILED
        item.error_message = exc.message[:2000]
        item.save(
            update_fields=["status", "outcome", "error_message", "updated_at"]
        )
        refresh_batch_stats(item.batch)
        return {
            "item_id": str(item.id),
            "status": "failed",
            "reason": (
                "insufficient_credits"
                if exc.code == "insufficient_credits"
                else "plan_quota_badge_scans"
            ),
            "code": exc.code,
        }

    try:
        document_bytes = download_item_bytes(item)
        service = LeadOcrService()
        with credits_scope(
            workspace_id=getattr(item.batch, "workspace_id", None),
            user_id=getattr(item.batch, "created_by_id", None),
            feature="lead_ocr",
            reference_type="scan_item",
            reference_id=str(item.id),
        ):
            extracted, confidence, method = service.extract_from_bytes(
                document_bytes,
                content_type=item.content_type or "image/jpeg",
            )
        item.extracted = extracted
        item.confidence = confidence
        item.ocr_method = method
        item.save(
            update_fields=["extracted", "confidence", "ocr_method", "updated_at"]
        )
        try:
            settle_ocr_scan(
                workspace=workspace,
                user=getattr(item.batch, "created_by", None),
                extracted=extracted,
                reference_type="scan_item",
                reference_id=str(item.id),
            )
        except PlanGateError as exc:
            item.status = LeadCardScanItem.Status.FAILED
            item.outcome = LeadCardScanItem.Outcome.FAILED
            item.error_message = exc.message[:2000]
            item.save(
                update_fields=["status", "outcome", "error_message", "updated_at"]
            )
            refresh_batch_stats(item.batch)
            return {
                "item_id": str(item.id),
                "status": "failed",
                "reason": (
                    "insufficient_credits"
                    if exc.code == "insufficient_credits"
                    else "plan_quota_badge_scans"
                    if exc.limit_key == "badge_scans_lifetime"
                    else "plan_quota_card_scans"
                    if exc.code == "quota_exceeded"
                    else "plan_feature_badge_scanning"
                ),
                "code": exc.code,
            }

        email = normalize_lead_email((extracted or {}).get("email") or "")
        # Email optional when OCR has name/company/phone — create provisional lead.
        from apps.leads.services.lead_provisional import has_ocr_identity

        if not email and not has_ocr_identity(extracted_to_lead_fields(extracted or {})):
            item.status = LeadCardScanItem.Status.SKIPPED
            item.outcome = LeadCardScanItem.Outcome.SKIPPED
            item.error_message = "No email or usable contact details found on card"
            item.save(
                update_fields=["status", "outcome", "error_message", "updated_at"]
            )
            refresh_batch_stats(item.batch)
            return {
                "item_id": str(item.id),
                "status": "skipped",
                "reason": "no_identity",
            }

        if not clean_identity_value((extracted or {}).get("company")):
            item.status = LeadCardScanItem.Status.SKIPPED
            item.outcome = LeadCardScanItem.Outcome.SKIPPED
            item.error_message = SCAN_COMPANY_REQUIRED
            item.save(
                update_fields=["status", "outcome", "error_message", "updated_at"]
            )
            refresh_batch_stats(item.batch)
            return {
                "item_id": str(item.id),
                "status": "skipped",
                "reason": "no_company",
            }

        try:
            lead, outcome = create_or_recapture_from_extracted(
                workspace_id=item.batch.workspace_id,
                event=item.batch.event,
                extracted=extracted,
                user=item.batch.created_by,
                enrich=item.batch.enrich
                or should_auto_enrich_scan(workspace, extracted),
                notes=item.notes or "",
                event_interest_level=item.event_interest_level,
                capture_fields=item.capture_fields or {},
            )
        except PlanGateError as exc:
            item.status = LeadCardScanItem.Status.FAILED
            item.outcome = LeadCardScanItem.Outcome.FAILED
            item.error_message = exc.message[:2000]
            item.save(
                update_fields=["status", "outcome", "error_message", "updated_at"]
            )
            refresh_batch_stats(item.batch)
            return {
                "item_id": str(item.id),
                "status": "failed",
                "reason": "plan_quota_contacts",
                "code": exc.code,
            }

        attachment = attach_card_image_to_lead(
            lead,
            s3_key=item.s3_key,
            content_type=item.content_type or "image/jpeg",
            filename=item.original_filename or "business-card.jpg",
            file_size=item.file_size,
            user=item.batch.created_by,
        )

        item.lead = lead
        item.attachment = attachment
        item.status = LeadCardScanItem.Status.COMPLETED
        item.outcome = outcome
        item.error_message = ""
        item.save(
            update_fields=[
                "lead",
                "attachment",
                "status",
                "outcome",
                "error_message",
                "updated_at",
            ]
        )
        refresh_batch_stats(item.batch)
        return {
            "item_id": str(item.id),
            "status": "completed",
            "outcome": outcome,
            "lead_id": str(lead.id),
        }
    except Exception as exc:
        logger.exception("Card scan item %s failed", item.id)
        item.status = LeadCardScanItem.Status.FAILED
        item.outcome = LeadCardScanItem.Outcome.FAILED
        item.error_message = str(exc)[:2000]
        item.save(
            update_fields=["status", "outcome", "error_message", "updated_at"]
        )
        refresh_batch_stats(item.batch)
        return {
            "item_id": str(item.id),
            "status": "failed",
            "reason": str(exc),
        }


_TERMINAL_BATCH_STATUSES = frozenset(
    {
        LeadCardScanBatch.Status.COMPLETED,
        LeadCardScanBatch.Status.FAILED,
        LeadCardScanBatch.Status.PARTIAL,
    }
)

# Collapse rapid single-card mobile batches into one in-app alert.
CARD_SCAN_NOTIFY_WINDOW_SECONDS = 120


def _sum_card_scan_stats(stats_list: list[dict[str, Any]]) -> dict[str, int]:
    keys = (
        "total",
        "completed",
        "failed",
        "skipped",
        "created",
        "recaptured",
    )
    out = {k: 0 for k in keys}
    for stats in stats_list:
        if not isinstance(stats, dict):
            continue
        for key in keys:
            out[key] += int(stats.get(key) or 0)
    return out


def build_card_scan_stats_title(
    stats: dict[str, Any],
    *,
    batch_status: str | None = None,
) -> str:
    """Human title from aggregate (or single-batch) card-scan stats."""
    created = int(stats.get("created") or 0)
    recaptured = int(stats.get("recaptured") or 0)
    completed = int(stats.get("completed") or 0)
    failed = int(stats.get("failed") or 0)
    skipped = int(stats.get("skipped") or 0)
    total = int(stats.get("total") or 0)

    parts: list[str] = []
    if created:
        parts.append(f"{created} created")
    if recaptured:
        parts.append(f"{recaptured} updated")
    if skipped:
        parts.append(f"{skipped} skipped")
    if failed:
        parts.append(f"{failed} failed")
    if not parts and completed:
        parts.append(f"{completed} completed")
    if not parts:
        parts.append(f"{total} processed" if total else "no items")

    if batch_status == LeadCardScanBatch.Status.FAILED and not created and not recaptured:
        title = "Card scan failed"
    elif failed or skipped:
        title = "Card scan finished with issues"
    else:
        title = "Card scan finished"

    return f"{title}: {', '.join(parts)}"[:500]


def build_card_scan_problem_description(
    *,
    batch_ids: list | None = None,
    batch: LeadCardScanBatch | None = None,
    limit: int = 8,
) -> str:
    """Filename + reason lines for failed/skipped items across one or more batches."""
    qs = LeadCardScanItem.objects.filter(
        status__in=[
            LeadCardScanItem.Status.FAILED,
            LeadCardScanItem.Status.SKIPPED,
        ]
    )
    if batch is not None:
        qs = qs.filter(batch=batch)
    elif batch_ids:
        qs = qs.filter(batch_id__in=batch_ids)
    else:
        return ""

    problem_items = list(qs.order_by("created_at")[:limit])
    detail_lines: list[str] = []
    for item in problem_items:
        name = (item.original_filename or "image").strip() or "image"
        reason = (item.error_message or item.outcome or item.status or "").strip()
        detail_lines.append(f"{name}: {reason}" if reason else name)
    remaining = qs.count() - len(problem_items)
    if remaining > 0:
        detail_lines.append(f"…and {remaining} more")
    return "\n".join(detail_lines)[:2000]


def card_scan_notification_group_key(
    *,
    workspace_id,
    recipient_id,
    now=None,
    window_seconds: int = CARD_SCAN_NOTIFY_WINDOW_SECONDS,
) -> str:
    """Stable group key so scans within the same time window share one alert."""
    from django.utils import timezone

    when = now or timezone.now()
    bucket = int(when.timestamp()) // max(1, int(window_seconds))
    return f"lead.card_scan:{workspace_id}:{recipient_id}:{bucket}"


def aggregate_recent_card_scan_summary(
    *,
    workspace_id,
    recipient_id,
    window_seconds: int = CARD_SCAN_NOTIFY_WINDOW_SECONDS,
    fallback_batch: LeadCardScanBatch | None = None,
    fallback_stats: dict[str, Any] | None = None,
    fallback_title: str = "",
    fallback_description: str = "",
) -> dict[str, Any]:
    """
    Sum terminal batches completed by this user in the notify window.

    Falls back to the current batch payload when no rows match (race / clock skew).
    """
    from datetime import timedelta

    from django.utils import timezone

    cutoff = timezone.now() - timedelta(seconds=max(1, int(window_seconds)))
    batches = list(
        LeadCardScanBatch.objects.filter(
            workspace_id=workspace_id,
            created_by_id=recipient_id,
            status__in=list(_TERMINAL_BATCH_STATUSES),
            completed_at__gte=cutoff,
        ).order_by("completed_at")
    )
    if not batches and fallback_batch is not None:
        batches = [fallback_batch]

    if batches:
        stats = _sum_card_scan_stats([b.stats or {} for b in batches])
        statuses = {b.status for b in batches}
        if statuses == {LeadCardScanBatch.Status.FAILED}:
            batch_status = LeadCardScanBatch.Status.FAILED
        elif LeadCardScanBatch.Status.PARTIAL in statuses or (
            LeadCardScanBatch.Status.FAILED in statuses
            and LeadCardScanBatch.Status.COMPLETED in statuses
        ):
            batch_status = LeadCardScanBatch.Status.PARTIAL
        else:
            batch_status = LeadCardScanBatch.Status.COMPLETED
        title = build_card_scan_stats_title(stats, batch_status=batch_status)
        description = build_card_scan_problem_description(
            batch_ids=[b.id for b in batches]
        )
        return {
            "title": title,
            "description": description,
            "stats": stats,
            "batch_count": len(batches),
            "latest_batch_id": str(batches[-1].id),
        }

    stats = fallback_stats or {}
    title = (fallback_title or build_card_scan_stats_title(stats))[:500]
    return {
        "title": title,
        "description": (fallback_description or "")[:2000],
        "stats": stats,
        "batch_count": 1,
        "latest_batch_id": str(fallback_batch.id) if fallback_batch else "",
    }


def build_card_scan_batch_summary(batch: LeadCardScanBatch) -> dict[str, Any]:
    """Title + description for the batch-complete notification."""
    stats = batch.stats or {}
    title = build_card_scan_stats_title(stats, batch_status=batch.status)
    description = build_card_scan_problem_description(batch=batch)
    return {
        "title": title,
        "description": description,
        "stats": stats,
    }


def emit_card_scan_batch_completed_notification(batch: LeadCardScanBatch) -> None:
    """
    Notify the user who started the batch (in-app + email via Lead prefs).
    Safe to call more than once — notification idempotency_key dedupes.
    """
    if not batch.created_by_id:
        return
    if batch.status not in _TERMINAL_BATCH_STATUSES:
        return

    summary = build_card_scan_batch_summary(batch)
    payload = {
        "batch_id": str(batch.id),
        "recipient_id": str(batch.created_by_id),
        "status": batch.status,
        "stats": summary["stats"],
        "title": summary["title"],
        "description": summary["description"],
        "target_url": (
            f"/events/{batch.workspace_id}/leads?cardScanBatch={batch.id}"
        ),
        "event_id": str(batch.event_id) if batch.event_id else None,
    }
    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            str(batch.workspace_id),
            "lead.card_scan_batch_completed",
            payload,
        )
    except Exception:
        logger.exception(
            "Failed to emit card scan batch notification for batch %s",
            batch.id,
        )


def refresh_batch_stats(batch: LeadCardScanBatch) -> dict[str, Any]:
    previous_status = batch.status
    counts = {
        row["status"]: row["c"]
        for row in batch.items.values("status").annotate(c=Count("id"))
    }
    outcomes = {
        row["outcome"]: row["c"]
        for row in batch.items.exclude(outcome="")
        .values("outcome")
        .annotate(c=Count("id"))
    }
    total = sum(counts.values())
    awaiting = counts.get(LeadCardScanItem.Status.AWAITING_UPLOAD, 0)
    stats = {
        "total": total,
        "awaiting_upload": awaiting,
        "pending": counts.get(LeadCardScanItem.Status.PENDING, 0),
        "processing": counts.get(LeadCardScanItem.Status.PROCESSING, 0),
        "completed": counts.get(LeadCardScanItem.Status.COMPLETED, 0),
        "failed": counts.get(LeadCardScanItem.Status.FAILED, 0),
        "skipped": counts.get(LeadCardScanItem.Status.SKIPPED, 0),
        "created": outcomes.get(LeadCardScanItem.Outcome.CREATED, 0),
        "recaptured": outcomes.get(LeadCardScanItem.Outcome.RECAPTURED, 0),
    }
    batch.stats = stats

    unfinished = (
        awaiting
        + stats["pending"]
        + stats["processing"]
    )
    if total == 0:
        batch.status = LeadCardScanBatch.Status.FAILED
        batch.error_message = batch.error_message or "No items in batch"
        batch.completed_at = timezone.now()
    elif awaiting and not (stats["pending"] or stats["processing"] or stats["completed"]):
        # Still collecting client uploads — do not treat as processing yet.
        batch.status = LeadCardScanBatch.Status.PENDING
        batch.completed_at = None
    elif unfinished == 0:
        if stats["failed"] == total:
            batch.status = LeadCardScanBatch.Status.FAILED
        elif stats["failed"] or stats["skipped"]:
            if stats["completed"]:
                batch.status = LeadCardScanBatch.Status.PARTIAL
            else:
                batch.status = LeadCardScanBatch.Status.COMPLETED
        else:
            batch.status = LeadCardScanBatch.Status.COMPLETED
        batch.completed_at = timezone.now()
    else:
        batch.status = LeadCardScanBatch.Status.PROCESSING
        batch.completed_at = None

    batch.save(
        update_fields=["stats", "status", "error_message", "completed_at", "updated_at"]
    )

    became_terminal = (
        previous_status not in _TERMINAL_BATCH_STATUSES
        and batch.status in _TERMINAL_BATCH_STATUSES
    )
    if became_terminal:
        emit_card_scan_batch_completed_notification(batch)

    return stats
