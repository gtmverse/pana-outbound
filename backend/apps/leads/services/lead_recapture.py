"""Re-capture existing leads when the same person is recorded again at the same event."""

from __future__ import annotations

from typing import Any, Optional

from apps.leads.models import Lead

MERGE_SCALAR_FIELDS = (
    "first_name",
    "last_name",
    "display_name",
    "company",
    "job_title",
    "phone",
    "email",
    "city",
    "state",
    "country",
    "website",
    "profile_image_url",
    "linkedin_url",
    "twitter_url",
    "instagram_url",
    "facebook_url",
    "industry",
    "company_size",
    "annual_revenue",
    "employee_count",
    "event_interest_level",
    "preferred_contact_method",
    "lead_score",
    "icp_match_score",
    "ai_lead_score",
    "department",
    "tech_stack",
    "interested_in",
    "purchase_timeline",
    "deal_budget_range",
    "meeting_intent",
    "customer_type",
    "notes",
    "decision_maker",
    "decision_role",
    "next_follow_up_date",
    "next_action",
    "detailed_next_action",
    "follow_up_reminder",
)

MERGE_FK_FIELDS = ("assigned_to", "team")

# The lead identity (lead_dedup.lead_identity_key) and the name it falls back to.
IDENTITY_FIELDS = frozenset({"display_name", "first_name", "last_name", "company"})


def _is_empty(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    if isinstance(value, (list, dict)):
        return len(value) == 0
    return False


def _normalize_change_value(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "pk"):
        return str(value.pk)
    return str(value)


def _source_label(source: str | None) -> str:
    if not source:
        return "capture"
    return dict(Lead.SOURCE_CHOICES).get(source, source.replace("_", " "))


def _event_label(lead: Lead) -> str:
    if lead.event_id and lead.event:
        return (lead.event.name or lead.event_name or "Event").strip()
    if lead.event_name:
        return lead.event_name.strip()
    return ""


def build_recapture_details(
    lead: Lead,
    *,
    source: str | None,
    user=None,
) -> str:
    event_name = _event_label(lead)
    source_label = _source_label(source)
    actor = ""
    if user:
        actor = (
            getattr(user, "name", None)
            or getattr(user, "get_full_name", lambda: "")()
            or getattr(user, "email", "")
            or ""
        ).strip()

    if event_name:
        details = f"Captured again at {event_name} via {source_label}"
    else:
        details = f"Captured again via {source_label}"

    if actor:
        details = f"{details} by {actor}"
    return details


def _merge_incoming_email(
    lead: Lead,
    incoming: dict[str, Any],
    update_fields: dict[str, Any],
    changes: dict[str, dict[str, str]],
) -> None:
    """
    Email is not the lead identity, so a recapture never replaces it.

    An empty email is filled; a different one is kept as an additional email,
    so the address CRM sync and campaigns already use stays primary.
    """
    from apps.leads.services.lead_dedup import normalize_lead_email

    new_email = normalize_lead_email(incoming.get("email"))
    if not new_email:
        return
    current = normalize_lead_email(lead.email)
    if not current:
        update_fields["email"] = new_email
        changes["email"] = {"old": "", "new": new_email}
        return
    if new_email == current:
        return
    extras = list(update_fields.get("additional_emails", lead.additional_emails) or [])
    known = {
        normalize_lead_email(item.get("value"))
        for item in extras
        if isinstance(item, dict)
    }
    if new_email in known:
        return
    update_fields["additional_emails"] = [
        *extras,
        {"value": new_email, "label": "other"},
    ]
    changes["additional_emails"] = {"old": str(lead.additional_emails or []), "new": new_email}


def _same_phone(a: str, b: str) -> bool:
    """Same number, with or without a country code (+91 98... vs 98...)."""
    if not a or not b:
        return False
    shorter, longer = sorted((a, b), key=len)
    return longer.endswith(shorter) and len(shorter) >= 6


def _merge_incoming_phone(
    lead: Lead,
    incoming: dict[str, Any],
    update_fields: dict[str, Any],
    changes: dict[str, dict[str, str]],
) -> None:
    """
    Like email: a recapture never replaces the lead's phone.

    An empty phone is filled; a different one is kept as an additional phone,
    so the number already used for calls and WhatsApp stays primary.
    """
    from apps.leads.services.lead_ocr_contacts import PHONE_TYPE_UNKNOWN, digits_only

    new_phone = str(incoming.get("phone") or "").strip()[:50]
    new_digits = digits_only(new_phone)
    if not new_digits:
        return
    current = (lead.phone or "").strip()
    if not digits_only(current):
        update_fields["phone"] = new_phone
        changes["phone"] = {"old": "", "new": new_phone}
        return
    if _same_phone(digits_only(current), new_digits):
        return
    extras = list(update_fields.get("additional_phones", lead.additional_phones) or [])
    if any(
        _same_phone(digits_only(item.get("value")), new_digits)
        for item in extras
        if isinstance(item, dict)
    ):
        return
    update_fields["additional_phones"] = [
        *extras,
        {"value": new_phone, "type": PHONE_TYPE_UNKNOWN, "label": ""},
    ]
    changes["additional_phones"] = {"old": str(lead.additional_phones or []), "new": new_phone}


def merge_incoming_lead_fields(
    lead: Lead,
    incoming: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, dict[str, str]]]:
    """
    Build field updates for an existing lead from incoming capture data.

    Fills empty fields and updates when incoming provides a new non-empty value.
    Returns (update_fields, changes) for activity logging.
    """
    update_fields: dict[str, Any] = {}
    changes: dict[str, dict[str, str]] = {}

    from apps.leads.services.lead_dedup import normalize_identity_part

    _merge_incoming_email(lead, incoming, update_fields, changes)
    _merge_incoming_phone(lead, incoming, update_fields, changes)

    for field in MERGE_SCALAR_FIELDS:
        if field not in incoming or field in ("email", "phone"):
            continue
        new_value = incoming[field]
        if _is_empty(new_value):
            continue
        old_value = getattr(lead, field, None)
        if old_value == new_value:
            continue
        # The identity matched, so a different spelling ("ABC TECHNOLOGIES")
        # is the same value: keep the stored one.
        if field in IDENTITY_FIELDS and normalize_identity_part(
            old_value
        ) == normalize_identity_part(new_value):
            continue
        if not _is_empty(old_value) and str(old_value) == str(new_value):
            continue
        update_fields[field] = new_value
        changes[field] = {
            "old": _normalize_change_value(old_value),
            "new": _normalize_change_value(new_value),
        }

    for field in MERGE_FK_FIELDS:
        if field not in incoming:
            continue
        new_value = incoming[field]
        if new_value is None:
            continue
        old_value = getattr(lead, field, None)
        old_id = getattr(old_value, "pk", None)
        new_id = getattr(new_value, "pk", new_value)
        if str(old_id or "") == str(new_id or ""):
            continue
        update_fields[field] = new_value
        changes[field] = {
            "old": _normalize_change_value(old_value),
            "new": _normalize_change_value(new_value),
        }

    incoming_custom = incoming.get("custom_fields_data")
    if isinstance(incoming_custom, dict) and incoming_custom:
        existing_custom = dict(lead.custom_fields_data or {})
        # An empty incoming value means "this source did not send it".
        filled_custom = {
            key: value
            for key, value in incoming_custom.items()
            if not _is_empty(value)
        }
        merged_custom = {**existing_custom, **filled_custom}
        if merged_custom != existing_custom:
            update_fields["custom_fields_data"] = merged_custom
            changes["custom_fields_data"] = {
                "old": str(existing_custom),
                "new": str(merged_custom),
            }

    incoming_tags = incoming.get("tags")
    if isinstance(incoming_tags, list) and incoming_tags:
        existing_tags = list(lead.tags or [])
        if incoming_tags != existing_tags:
            update_fields["tags"] = incoming_tags
            changes["tags"] = {
                "old": str(existing_tags),
                "new": str(incoming_tags),
            }

    return update_fields, changes


def _link_new_email(lead: Lead) -> None:
    """A lead that just gained its first email: link it to the person, and it
    is no longer waiting for one."""
    from apps.leads.services.lead_provisional import clear_lead_needs_email
    from apps.leads.services.person_identity import attach_email_to_person

    attach_email_to_person(lead.person if lead.person_id else None, lead.email)
    clear_lead_needs_email(lead)


def recapture_lead(
    lead: Lead,
    *,
    incoming_data: dict[str, Any],
    user=None,
    source: str | None = None,
) -> Lead:
    """
    Update an existing lead and log a re-capture activity entry.

    Does not create a new lead row. When the capture is for a different event,
    records cross-event attendance in history before updating the snapshot.
    """
    from apps.leads.models.activity import LeadActivity
    from apps.leads.services.person_event_history import log_cross_event_capture

    capture_source = source or incoming_data.get("source") or lead.source
    incoming_event = incoming_data.get("event")
    incoming_event_id = (
        str(getattr(incoming_event, "pk", incoming_event))
        if incoming_event is not None
        else None
    )
    current_event_id = str(lead.event_id) if lead.event_id else None

    update_fields, changes = merge_incoming_lead_fields(lead, incoming_data)

    prior_event_snapshot: dict[str, Any] | None = None
    prior_event = None
    cross_event = (
        incoming_event is not None
        and incoming_event_id is not None
        and incoming_event_id != current_event_id
    )
    if cross_event and current_event_id:
        prior_event = lead.event if lead.event_id and lead.event else None
        if not prior_event:
            from apps.events.models import Event

            prior_event = Event.objects.filter(id=current_event_id).first()
        if prior_event:
            prior_date = prior_event.start_date or lead.event_date
            prior_event_snapshot = {
                "id": current_event_id,
                "name": prior_event.name or lead.event_name or "",
                "date": prior_date,
            }

    if cross_event:
        if prior_event:
            log_cross_event_capture(
                lead,
                prior_event,
                user=user,
                source=capture_source,
            )
        log_cross_event_capture(
            lead,
            incoming_event,
            user=user,
            source=capture_source,
        )
        update_fields["event"] = incoming_event
        update_fields["event_name"] = getattr(incoming_event, "name", None) or ""
        start_date = getattr(incoming_event, "start_date", None)
        if start_date is not None:
            update_fields["event_date"] = start_date

    if update_fields:
        for field, value in update_fields.items():
            setattr(lead, field, value)
        lead.save(update_fields=[*update_fields.keys(), "updated_at"])
    else:
        lead.save(update_fields=["updated_at"])

    if "email" in update_fields:
        _link_new_email(lead)

    activity_changes = dict(changes)
    if prior_event_snapshot:
        activity_changes["previous_event_id"] = prior_event_snapshot["id"]
        activity_changes["previous_event_name"] = prior_event_snapshot["name"]
        prior_date = prior_event_snapshot.get("date")
        if prior_date:
            activity_changes["previous_event_date"] = (
                prior_date.isoformat()
                if hasattr(prior_date, "isoformat")
                else str(prior_date)
            )

    if lead.event_id:
        from apps.leads.services.person_event_history import _serialize_event_date

        activity_changes["event_id"] = str(lead.event_id)
        activity_changes["event_name"] = lead.event_name or _event_label(lead)
        serialized_date = _serialize_event_date(lead.event_date)
        if serialized_date:
            activity_changes["event_date"] = serialized_date

    details = build_recapture_details(lead, source=capture_source, user=user)
    LeadActivity.objects.create(
        lead=lead,
        user=user,
        action="lead_recaptured",
        details=details,
        changes=activity_changes,
    )

    # Latest-touch only for engagement activities; never change Event Lead Source.
    try:
        from apps.leads.services.attribution import (
            apply_latest_touch,
            is_engagement_source,
            map_capture_method,
            map_event_lead_source,
        )
        from apps.leads.services.lifecycle import promote_from_lead

        if is_engagement_source(capture_source):
            latest_fields = apply_latest_touch(
                lead,
                event_source=map_event_lead_source(capture_source),
                capture_method=map_capture_method(capture_source),
                activity_source=map_event_lead_source(capture_source),
                source_channel="event" if lead.event_id else "",
                source_platform="Pana",
                campaign=lead.event_name or "",
            )
            if latest_fields:
                lead.save(update_fields=[*latest_fields, "updated_at"])
        promote_from_lead(lead, source="event")
    except Exception:
        pass

    return lead


def recapture_response_payload(lead: Lead) -> dict:
    event_name = _event_label(lead)
    if event_name:
        message = (
            f"Lead already exists for {event_name}. "
            "Capture logged on the existing lead."
        )
    else:
        message = (
            "Lead already exists in this workspace. "
            "Capture logged on the existing lead."
        )
    return {
        "recaptured": True,
        "message": message,
        "existing_lead_id": str(lead.id),
        "existing_lead_slug": lead.slug or "",
    }
