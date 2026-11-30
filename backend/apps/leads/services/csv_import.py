"""
Shared CSV parsing and bulk lead import for preview + import endpoints.
"""
import csv
import io
import secrets
import string
from typing import Optional

from django.db import transaction

from apps.events.models import Event
from apps.leads.models.lead import Lead
from apps.leads.services.csv_field_mapper import (
    _parse_custom_field_mapping,
    get_field_from_row,
    get_hybrid_mapping,
    get_workspace_lead_custom_fields,
    parse_mapping_param,
    validate_user_mapping,
)
from apps.leads.services.csv_import_fields import (
    ImportValueResolver,
    field_options,
)

from apps.leads.models.person import Person
from apps.leads.services.import_enrichment import email_lookup_credit_cost_str
from apps.leads.services.lead_dedup import (
    clean_identity_value,
    lead_identity_key,
    lead_identity_name,
    normalize_lead_email,
)
from apps.leads.services.person_merge import get_or_create_person_by_phone

PREVIEW_SAMPLE_ROWS = 3

_LEAD_HAS_STATE_FIELD = any(
    field.name == "state" for field in Lead._meta.local_fields
)


def parse_csv_upload(file) -> tuple[list[dict], list[str]]:
    """Decode uploaded CSV and return (rows, headers)."""
    raw_data = file.read()
    try:
        data_set = raw_data.decode("utf-8-sig")
    except UnicodeDecodeError:
        data_set = raw_data.decode("latin-1")

    reader = csv.DictReader(io.StringIO(data_set))
    rows = list(reader)
    # Drop unnamed leftover columns (DictReader key is None for trailing commas).
    for row in rows:
        row.pop(None, None)
    raw_headers = list(rows[0].keys()) if rows else list(reader.fieldnames or [])
    headers = [h for h in raw_headers if h is not None and str(h).strip() != ""]
    return rows, headers


def resolve_mapping(
    headers: list,
    mapping_param,
    workspace_id=None,
) -> tuple[dict, bool, Optional[str]]:
    """
    Returns (mapping, used_llm, error_message).
    Uses user mapping when provided; otherwise hybrid auto-mapping.
    """
    user_mapping = parse_mapping_param(mapping_param)
    if user_mapping is not None:
        validated, err = validate_user_mapping(
            user_mapping, headers, workspace_id=workspace_id
        )
        if err:
            return {}, False, err
        return validated, False, None

    custom_fields = (
        get_workspace_lead_custom_fields(workspace_id) if workspace_id else None
    )
    mapping, used_llm = get_hybrid_mapping(headers, custom_fields=custom_fields)
    return mapping, used_llm, None


def _coerce_custom_field_value(field, raw: str):
    """Best-effort coercion for CSV cell values into custom field types."""
    value = raw.strip()
    if not value:
        return None

    field_type = field.type
    if field_type == "checkbox":
        return value.lower() in ("1", "true", "yes", "y", "x", "checked")
    if field_type == "number":
        try:
            if "." in value:
                return float(value)
            return int(value)
        except ValueError:
            return value
    if field_type == "multi_select":
        parts = [p.strip() for p in value.replace(";", ",").split(",") if p.strip()]
        return parts if parts else value
    if field_type == "rating":
        try:
            return int(float(value))
        except ValueError:
            return value
    return value


def _custom_fields_from_row(row: dict, mapping: dict, field_defs_by_name: dict) -> dict:
    data = {}
    for csv_header, canonical in mapping.items():
        custom_name = _parse_custom_field_mapping(canonical)
        if not custom_name or custom_name not in field_defs_by_name:
            continue
        if csv_header not in row:
            continue
        raw = str(row[csv_header]).strip()
        if not raw:
            continue
        field = field_defs_by_name[custom_name]
        coerced = _coerce_custom_field_value(field, raw)
        if coerced is not None:
            data[custom_name] = coerced
    return data


def build_preview_payload(rows: list, headers: list, workspace_id=None) -> dict:
    mapping, used_llm, _ = resolve_mapping(headers, None, workspace_id=workspace_id)
    sample_rows = rows[:PREVIEW_SAMPLE_ROWS]
    # Empty cells per column, so the modal can estimate "Find missing emails"
    # lookups (rows with an empty email column) for whichever column is mapped.
    empty_counts = {
        header: sum(1 for r in rows if not str(r.get(header) or "").strip())
        for header in headers
    }
    return {
        "headers": headers,
        "suggested_mapping": mapping,
        "mapping_inferred_by_ai": used_llm,
        "row_count": len(rows),
        "sample_rows": sample_rows,
        "fields": field_options(),
        "empty_counts": empty_counts,
        # Product credits per "Find missing emails" lookup (workspace balance).
        "enrichment_credits_per_lead": email_lookup_credit_cost_str(),
    }


def _build_workspace_event_lookup(workspace_id) -> dict[str, Event]:
    """Case-insensitive event name -> Event (first match wins for duplicates)."""
    lookup: dict[str, Event] = {}
    for ev in Event.objects.filter(workspace_id=workspace_id).only(
        "id", "name", "start_date"
    ):
        key = (ev.name or "").strip().lower()
        if key and key not in lookup:
            lookup[key] = ev
    return lookup


def _resolve_event_for_row(
    row_event_name: str,
    *,
    default_event: Optional[Event],
    event_lookup: dict[str, Event],
) -> tuple[Optional[Event], str]:
    """Return (matched event, unmatched event name for denormalized storage)."""
    name = (row_event_name or "").strip()
    if name:
        matched = event_lookup.get(name.lower())
        if matched:
            return matched, ""
        return None, name
    if default_event:
        return default_event, ""
    return None, ""


def _lead_event_fields(
    event: Optional[Event],
    *,
    fallback_event_name: str = "",
) -> dict:
    if event:
        return {
            "event": event,
            "event_name": event.name,
            "event_date": event.start_date,
        }
    if fallback_event_name:
        return {
            "event": None,
            "event_name": fallback_event_name,
            "event_date": None,
        }
    return {
        "event": None,
        "event_name": "",
        "event_date": None,
    }


def rows_to_lead_data(
    rows: list,
    mapping: dict,
    *,
    workspace_id=None,
    resolver: Optional[ImportValueResolver] = None,
) -> list[dict]:
    field_defs_by_name = {}
    if workspace_id:
        field_defs_by_name = {
            f.name: f for f in get_workspace_lead_custom_fields(workspace_id)
        }

    def clip(value: str, field_name: str) -> str:
        return value[: Lead._meta.get_field(field_name).max_length]

    row_data = []
    for row in rows:
        row_data.append({
            "email": get_field_from_row(row, "email", mapping),
            "phone": clip(get_field_from_row(row, "phone", mapping), "phone"),
            "first_name": clip(get_field_from_row(row, "first_name", mapping), "first_name"),
            "last_name": clip(get_field_from_row(row, "last_name", mapping), "last_name"),
            "display_name": clip(
                get_field_from_row(row, "display_name", mapping), "display_name"
            ),
            "company": clip(get_field_from_row(row, "company", mapping), "company"),
            "job_title": clip(get_field_from_row(row, "job_title", mapping), "job_title"),
            "event_name": get_field_from_row(row, "event_name", mapping),
            "custom_fields_data": _custom_fields_from_row(
                row, mapping, field_defs_by_name
            ),
            "resolved": resolver.resolve_row(row, mapping) if resolver else None,
        })
    return row_data


def _merged_tags(existing, incoming: list[dict]) -> list:
    """Existing tags plus any new ones — an import adds tags, never removes."""
    def keys(tag) -> set[str]:
        if isinstance(tag, dict):
            return {
                str(tag.get("tag_id") or "").lower(),
                str(tag.get("title") or "").strip().lower(),
            } - {""}
        return {str(tag).strip().lower()}

    merged = list(existing or [])
    seen: set[str] = set()
    for tag in merged:
        seen |= keys(tag)
    for tag in incoming:
        tag_keys = keys(tag)
        if not tag_keys & seen:
            merged.append(tag)
            seen |= tag_keys
    return merged


def _apply_lifecycle(lead: Lead, stage: str) -> None:
    """Set the contact's lifecycle the way a manual edit on the lead does."""
    from apps.leads.services.lifecycle import promote_pana_lifecycle
    from apps.leads.services.workspace_contact import get_or_create_workspace_contact

    if not lead.workspace_id or not lead.person_id:
        return
    contact, _ = get_or_create_workspace_contact(
        workspace_id=lead.workspace_id,
        person=lead.person,
        lead_source=lead.source,
        owner=lead.assigned_to,
    )
    promote_pana_lifecycle(contact, stage, source="manual", allow_downgrade=True)


def _apply_to_existing_lead(lead: Lead, resolved, *, user) -> None:
    """Fields re-capture doesn't merge, for a row that matched an existing lead.

    Status follows the file; consent can be recorded but not withdrawn;
    WhatsApp number and address only fill blanks; notes are added to the
    thread. UTM/referrer are left alone — they describe the first touch.
    """
    from apps.leads.models.note import LeadNote
    from apps.leads.services.lead_notes import add_lead_note

    fields = resolved.fields
    update_fields = []
    status = fields.get("status")
    if status and lead.status != status:
        lead.status = status
        update_fields.append("status")
    if fields.get("consent_given") and not lead.consent_given:
        lead.consent_given = True
        lead.consent_at = fields.get("consent_at")
        update_fields += ["consent_given", "consent_at"]
    for name in ("whatsapp_phone", "address"):
        if fields.get(name) and not getattr(lead, name):
            setattr(lead, name, fields[name])
            update_fields.append(name)
    if update_fields:
        lead.save(update_fields=[*update_fields, "updated_at"])

    notes = (fields.get("notes") or "").strip()
    if notes and not LeadNote.objects.filter(lead=lead, body=notes).exists():
        add_lead_note(lead=lead, body=notes, created_by=user, sync_legacy=False)
    if resolved.lifecycle_stage:
        _apply_lifecycle(lead, resolved.lifecycle_stage)


def _phone_shapes(phone: str) -> list[str]:
    """The forms a number may already be stored under.

    Some paths save E.164 ("+9198..."), others the digits alone — matching one
    shape exactly is how the same handset ends up as two people.
    """
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    if not digits:
        return []
    return [phone, digits, f"+{digits}"]


def _row_identity(data: dict) -> tuple[str, str]:
    """(first name, company) for the lead identity; first name falls back to
    the first word of Full Name."""
    first = clean_identity_value(data["first_name"])
    if not first:
        first = clean_identity_value(data["display_name"]).split(" ")[0]
    return first, clean_identity_value(data["company"])


def _merge_row_into_pending(lead: Lead, incoming: dict, resolved) -> None:
    """A later row of the same file for a lead not yet written: merge into it
    the way a recapture would, so the file makes one lead."""
    from apps.leads.services.lead_recapture import merge_incoming_lead_fields

    incoming = dict(incoming)
    notes = (incoming.pop("notes", "") or "").strip()
    if "tags" in incoming:
        incoming["tags"] = _merged_tags(lead.tags, incoming["tags"])
    updates, _ = merge_incoming_lead_fields(lead, incoming)
    for field, value in updates.items():
        setattr(lead, field, value)

    fields = resolved.fields
    if fields.get("status"):
        lead.status = fields["status"]
    if fields.get("consent_given") and not lead.consent_given:
        lead.consent_given = True
        lead.consent_at = fields.get("consent_at")
    for name in ("whatsapp_phone", "address"):
        if fields.get(name) and not getattr(lead, name):
            setattr(lead, name, fields[name])
    if notes and notes not in (lead.notes or ""):
        lead.notes = f"{lead.notes.strip()}\n\n{notes}" if (lead.notes or "").strip() else notes

    if "email" in updates:
        from apps.leads.services.person_identity import attach_email_to_person

        attach_email_to_person(lead.person, lead.email)


def _resolve_import_person(data: dict, *, first_name: str, company: str) -> Person:
    """
    Person for a row that matched no lead.

    A known email whose person has a compatible first name wins; then a known
    phone number (the same handset is almost always the same person, whatever
    the name); otherwise a new person — with the row's email unless another
    person already holds it (see resolve_person_for_new_lead).
    """
    from apps.leads.services.person_identity import (
        find_person_by_email,
        person_matches_first_name,
        resolve_person_for_new_lead,
    )

    email = normalize_lead_email(data["email"])
    phone = data["phone"]
    holder = find_person_by_email(email) if email else None
    if holder and person_matches_first_name(holder, first_name):
        return holder
    if phone and (stored := _stored_phone_for(phone)):
        person, _ = get_or_create_person_by_phone(stored)
        return person
    return resolve_person_for_new_lead(
        email=email,
        first_name=first_name,
        last_name=data["last_name"],
        display_name=data["display_name"],
        company=company,
        job_title=data["job_title"],
        phone=phone,
    )


def _duplicate_email_row(row_number: int, email: str, lead: Lead) -> dict:
    """A row skipped because another lead already has its email."""
    who = lead.display_name or lead.first_name or ""
    return {
        "row": row_number,
        "email": email,
        "existing_lead_id": str(lead.id),
        "existing_lead": f"{who}, {lead.company}" if lead.company else who,
    }


def _stored_phone_for(phone: str) -> str | None:
    """The exact primary_phone value an existing person holds, if any."""
    shapes = _phone_shapes(phone)
    if not shapes:
        return None
    match = (
        Person.objects.filter(primary_phone__in=shapes)
        .order_by("created_at")
        .values_list("primary_phone", flat=True)
        .first()
    )
    return match


@transaction.atomic
def run_bulk_lead_import(
    rows: list,
    mapping: dict,
    *,
    event: Optional[Event],
    user,
    workspace_id=None,
    enrich_missing_emails: bool = False,
) -> dict:
    """
    Create persons and leads from parsed rows. Returns API response dict.

    Each row needs First Name (or Full Name) and Company; email is optional.
    Rows for the same name (Full Name, else First + Last Name) + Company — in
    the file or already in the workspace — update one lead. A row matching no
    name + company whose email another lead already has is skipped, leaving
    that lead unchanged (as manual create). With enrich_missing_emails, leads
    still without an email are queued for an email lookup after the import
    commits.
    """
    if workspace_id is None and event is not None:
        workspace_id = event.workspace_id
    if workspace_id is None:
        raise ValueError('workspace_id is required for CSV import')

    resolver = ImportValueResolver(workspace_id, user=user)
    row_data = rows_to_lead_data(
        rows, mapping, workspace_id=workspace_id, resolver=resolver
    )
    event_lookup = _build_workspace_event_lookup(workspace_id)

    from apps.leads.services.lead_dedup import (
        find_duplicate_lead,
        find_existing_lead_for_email_in_workspace,
    )
    from apps.leads.services.lead_recapture import recapture_lead

    leads_to_create = []
    # Lifecycle lives on the contact, so it's applied once the lead exists.
    lifecycle_for_new = []
    # Name + Company -> lead, for rows of this file. New leads are only
    # written by bulk_create at the end, so the database alone cannot see a
    # second row for a lead the file itself introduced.
    pending_by_key: dict[str, int] = {}
    existing_by_key: dict[str, Lead] = {}
    # Email -> pending lead, for the email check on later rows of the file.
    pending_by_email: dict[str, int] = {}
    recaptured_count = 0
    recaptured_ids = []
    errors = []
    duplicate_email_rows = []

    alphabet = string.ascii_uppercase + string.digits
    needed_slugs_count = len(row_data)
    unique_slugs = set()
    while len(unique_slugs) < needed_slugs_count:
        unique_slugs.add("".join(secrets.choice(alphabet) for _ in range(8)))

    existing_slugs = set(
        Lead.objects.filter(slug__in=unique_slugs).values_list("slug", flat=True)
    )
    available_slugs = list(unique_slugs - existing_slugs)

    for idx, data in enumerate(row_data):
        email = normalize_lead_email(data["email"])
        phone = data["phone"]
        first_name, company = _row_identity(data)

        missing = [
            label
            for label, value in (("First Name", first_name), ("Company", company))
            if not value
        ]
        if missing:
            errors.append({
                "row": idx + 1,
                "error": f"{' and '.join(missing)} {'is' if len(missing) == 1 else 'are'} required",
            })
            continue

        identity_name = lead_identity_name(
            data["display_name"], first_name, data["last_name"]
        )
        key = lead_identity_key(identity_name, company)

        resolved_event, unmatched_event_name = _resolve_event_for_row(
            data.get("event_name") or "",
            default_event=event,
            event_lookup=event_lookup,
        )
        event_fields = _lead_event_fields(
            resolved_event,
            fallback_event_name=unmatched_event_name,
        )

        resolved = data["resolved"]
        mapped_fields = resolved.fields
        incoming_data = {
            **event_fields,
            **mapped_fields,
            "first_name": first_name,
            "last_name": data["last_name"],
            "display_name": data["display_name"],
            "company": company,
            "job_title": data["job_title"],
            "email": email or None,
            "phone": phone,
            "source": "csv",
            "custom_fields_data": data.get("custom_fields_data") or {},
        }

        if key in pending_by_key:
            pending_index = pending_by_key[key]
            pending_lead = leads_to_create[pending_index]
            _merge_row_into_pending(pending_lead, incoming_data, resolved)
            if pending_lead.email:
                pending_by_email.setdefault(
                    normalize_lead_email(pending_lead.email), pending_index
                )
            if resolved.lifecycle_stage:
                lifecycle_for_new[pending_index] = resolved.lifecycle_stage
            recaptured_count += 1
            continue

        duplicate = existing_by_key.get(key) or find_duplicate_lead(
            workspace_id,
            name=identity_name,
            company=company,
            event_id=str(resolved_event.id) if resolved_event else None,
        )
        if duplicate:
            existing_by_key[key] = duplicate
            if "tags" in mapped_fields:
                incoming_data["tags"] = _merged_tags(
                    duplicate.tags, mapped_fields["tags"]
                )
            recapture_lead(
                duplicate,
                incoming_data=incoming_data,
                user=user,
                source="csv",
            )
            _apply_to_existing_lead(duplicate, resolved, user=user)
            recaptured_count += 1
            recaptured_ids.append(duplicate.id)
            continue

        # Second check, as manual create: no lead has this name + company but
        # one already has the email (in the workspace or earlier in the file).
        # The row is skipped; that lead is not changed.
        if email:
            same_email_lead = (
                leads_to_create[pending_by_email[email]]
                if email in pending_by_email
                else find_existing_lead_for_email_in_workspace(
                    workspace_id, email, prefer_no_event=False
                )
            )
            if same_email_lead:
                duplicate_email_rows.append(
                    _duplicate_email_row(idx + 1, email, same_email_lead)
                )
                continue

        person = _resolve_import_person(data, first_name=first_name, company=company)
        full_name_parts = person.full_name.split(" ") if person.full_name else []
        last_name_default = (
            " ".join(full_name_parts[1:]) if len(full_name_parts) > 1 else ""
        )

        lead_kwargs = {
            "slug": available_slugs.pop() if available_slugs else None,
            "workspace_id": workspace_id,
            "workspace_assignment_source": "explicit",
            "person": person,
            "city": "",
            "country": "",
            # The workspace's default, as every other capture path uses; the
            # model's own default ("qualified") skipped the "New" stage.
            "status": resolver.default_status,
            **mapped_fields,
            **event_fields,
            "first_name": first_name,
            "last_name": data["last_name"] or last_name_default,
            "display_name": identity_name,
            "company": company,
            "job_title": data["job_title"],
            "email": email or None,
            "phone": phone,
            "source": "csv",
            "captured_by": user,
            "custom_fields_data": incoming_data["custom_fields_data"],
        }
        if _LEAD_HAS_STATE_FIELD:
            lead_kwargs.setdefault("state", "")
        if any(mapped_fields.get(f) for f in ("city", "state", "country")):
            lead_kwargs["location_source"] = "contact"
        if resolved.attribution:
            lead_kwargs["raw_payload"] = {"attribution": resolved.attribution}

        pending_by_key[key] = len(leads_to_create)
        if email:
            pending_by_email[email] = len(leads_to_create)
        leads_to_create.append(Lead(**lead_kwargs))
        lifecycle_for_new.append(resolved.lifecycle_stage)

    # Each follow-up step below runs in its own savepoint: the import is one
    # transaction, and a database error swallowed by these handlers would
    # otherwise leave it unusable for every step after.
    if leads_to_create:
        from apps.billing.entitlements import assert_contacts
        from apps.workspaces.models import Workspace

        workspace = Workspace.objects.filter(pk=workspace_id).first()
        if workspace:
            assert_contacts(workspace, delta=len(leads_to_create))
        created_leads = Lead.objects.bulk_create(leads_to_create, batch_size=1000)
        try:
            from apps.leads.models.activity import LeadActivity

            with transaction.atomic():
                LeadActivity.objects.bulk_create(
                    [
                        LeadActivity(
                            lead=lead,
                            user=user,
                            action="lead_created",
                            details="Lead imported via CSV",
                        )
                        for lead in created_leads
                    ],
                    batch_size=1000,
                )
        except Exception as e:
            print(f"Failed to log bulk import activities: {e}")
        try:
            from apps.leads.services.lead_event_attendance import log_lead_event_attendance

            with transaction.atomic():
                for lead in created_leads:
                    if lead.event_id:
                        log_lead_event_attendance(lead, user=user)
        except Exception as e:
            print(f"Failed to log event attendance for CSV import: {e}")
        try:
            from apps.leads.services.attribution import apply_attribution_and_save
            from apps.leads.services.lifecycle import promote_from_lead

            with transaction.atomic():
                for lead in created_leads:
                    apply_attribution_and_save(lead, created=True)
                    promote_from_lead(lead, source="event")
        except Exception as e:
            print(f"Failed to apply contact lifecycle for CSV import: {e}")
        try:
            from apps.leads.services.lead_notes import seed_lead_note_from_legacy

            with transaction.atomic():
                for lead, stage in zip(created_leads, lifecycle_for_new):
                    if (lead.notes or "").strip():
                        # The Notes column reads the notes thread, not lead.notes.
                        seed_lead_note_from_legacy(lead=lead, created_by=user)
                    if stage:
                        _apply_lifecycle(lead, stage)
        except Exception as e:
            print(f"Failed to apply imported notes/lifecycle for CSV import: {e}")

    all_lead_ids = list(dict.fromkeys(
        [str(lead.id) for lead in (created_leads if leads_to_create else [])]
        + [str(lead_id) for lead_id in recaptured_ids]
    ))

    enrichment_queued_count = 0
    enrichment_lead_ids: list[str] = []
    enrichment_started_at = None
    if enrich_missing_emails and all_lead_ids:
        from django.db.models import Q
        from django.utils import timezone

        from apps.leads.tasks import schedule_missing_email_enrichment

        enrichment_started_at = timezone.now().isoformat()
        enrichment_lead_ids = [
            str(lead_id)
            for lead_id in Lead.objects.filter(id__in=all_lead_ids)
            .filter(Q(email__isnull=True) | Q(email=""))
            .values_list("id", flat=True)
        ]
        enrichment_queued_count = schedule_missing_email_enrichment(enrichment_lead_ids)

    message_parts = []
    if leads_to_create:
        message_parts.append(f"imported {len(leads_to_create)} leads")
    if recaptured_count:
        message_parts.append(f"updated {recaptured_count} existing leads")
    if message_parts:
        message = f"Successfully {' and '.join(message_parts)}"
    else:
        message = "No leads imported"
    if duplicate_email_rows:
        skipped = len(duplicate_email_rows)
        message += (
            f". Skipped {skipped} {'row' if skipped == 1 else 'rows'} whose email "
            "is already on another lead"
        )

    return {
        "message": message,
        "created_count": len(leads_to_create),
        "recaptured_count": recaptured_count,
        "errors": errors,
        # Rows skipped because their email is already on a lead with another
        # name + company: [{"row", "email", "existing_lead_id", "existing_lead"}].
        "duplicate_email_rows": duplicate_email_rows,
        # Cells that matched no option (e.g. an unknown status) and were left
        # empty: [{"field", "value", "rows"}].
        "warnings": resolver.warnings(),
        "lead_ids": all_lead_ids,
        # Email lookups run in the background and update these same leads.
        "enrichment_queued_count": enrichment_queued_count,
        # Pass both to bulk-import/enrichment-status/ for net credits consumed.
        "enrichment_lead_ids": enrichment_lead_ids,
        "enrichment_started_at": enrichment_started_at,
        "enrichment_credits_per_lead": email_lookup_credit_cost_str(),
    }

