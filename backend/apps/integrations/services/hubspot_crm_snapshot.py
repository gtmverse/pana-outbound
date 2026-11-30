"""
Sync-only HubSpot CRM data mirrored onto Pana leads. Nothing here is ever
written back to HubSpot.

    Lifecycle / Lead Status      the contact's lifecyclestage and hs_lead_status
    Meeting / Demo Created       the contact's associated meetings
    Meeting Outcome              the latest meeting's hs_meeting_outcome
    Opportunity / Deal Created   the earliest associated deal's create date
    Deal Stage / Deal Amount     the most recently created deal's stage and amount
    Closed Won / Amount          whether any deal is won, and the won amounts summed
    Contact <-> Company          the associated (primary) company
    Contact <-> Deal             the associated deal ids

The snapshot is kept on Lead.raw_payload["hubspot_crm"]. Lifecycle, meeting
and deal state is also mirrored onto the WorkspaceContact, which moves the
Pana lifecycle forward (never back).

Every dataset is best effort. A portal that did not grant a scope (companies
need crm.objects.companies.read) leaves that part of the snapshot as it was,
rather than recording "no company".
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone as dt_timezone
from decimal import Decimal, InvalidOperation

import requests
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from apps.integrations.services import hubspot_properties

logger = logging.getLogger(__name__)

utc = dt_timezone.utc

HUBSPOT_API_BASE = "https://api.hubapi.com"
SNAPSHOT_PAYLOAD_KEY = "hubspot_crm"

CONTACT_STATUS_PROPERTIES = ["lifecyclestage", "hs_lead_status"]
DEAL_PROPERTIES = [
    "dealname",
    "amount",
    "dealstage",
    "pipeline",
    "deal_currency_code",
    "createdate",
    "closedate",
    "hs_is_closed_won",
    "hs_is_closed",
]
MEETING_PROPERTIES = [
    "hs_meeting_title",
    "hs_meeting_start_time",
    "hs_meeting_outcome",
    "hs_createdate",
]
COMPANY_PROPERTIES = ["name", "domain"]

# HubSpot-defined association type for a contact's primary company.
PRIMARY_COMPANY_ASSOCIATION_TYPE = 1

# Parts of the snapshot, by the dataset that fills them. When a dataset cannot
# be read, its fields keep their previous values.
_DATASET_FIELDS = {
    "deals": [
        "deal_ids",
        "deals",
        "deal_outcome",
        "deal_created_at",
        "deal_stage",
        "deal_amount",
        "deal_currency",
        "closed_won",
        "closed_won_amount",
        "closed_won_at",
    ],
    "companies": ["company"],
    "meetings": [
        "meeting_count",
        "latest_meeting",
        "meeting_booked_at",
        "meeting_attended_at",
    ],
}

_BATCH_SIZE = 100
_MAX_DEALS_KEPT = 20
_TIMEOUT = 30


def _headers(access_token: str) -> dict:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }


def _chunks(items: list, size: int = _BATCH_SIZE):
    for start in range(0, len(items), size):
        yield items[start : start + size]


# ---------------------------------------------------------------------------
# HubSpot API helpers
# ---------------------------------------------------------------------------

def _batch_associations(
    access_token: str,
    to_object: str,
    contact_ids: list[str],
    *,
    primary_type_id: int | None = None,
) -> tuple[dict[str, list[str]], str | None]:
    """
    {contact id: [associated object ids]}. With primary_type_id, an object
    associated with that type (the primary company) is listed first.
    """
    url = f"{HUBSPOT_API_BASE}/crm/v4/associations/contacts/{to_object}/batch/read"
    out: dict[str, list[str]] = {}
    for chunk in _chunks(contact_ids):
        try:
            resp = requests.post(
                url,
                json={"inputs": [{"id": str(cid)} for cid in chunk]},
                headers=_headers(access_token),
                timeout=_TIMEOUT,
            )
        except Exception as exc:
            return out, str(exc)
        # 207: some contacts had no associations - the rest are still results.
        if resp.status_code not in (200, 207):
            return out, f"HTTP {resp.status_code}: {resp.text[:300]}"
        for row in resp.json().get("results") or []:
            from_id = str((row.get("from") or {}).get("id") or "")
            if not from_id:
                continue
            targets = row.get("to") or []
            if primary_type_id is not None:
                targets = sorted(
                    targets,
                    key=lambda t: 0
                    if any(
                        a.get("typeId") == primary_type_id for a in (t.get("associationTypes") or [])
                    )
                    else 1,
                )
            out[from_id] = [str(t["toObjectId"]) for t in targets if t.get("toObjectId")]
    return out, None


def _batch_read(
    access_token: str,
    object_type: str,
    object_ids: list[str],
    properties: list[str],
) -> tuple[dict[str, dict], str | None]:
    """{object id: properties} for the given CRM objects."""
    url = f"{HUBSPOT_API_BASE}/crm/v3/objects/{object_type}/batch/read"
    out: dict[str, dict] = {}
    for chunk in _chunks(object_ids):
        try:
            resp = requests.post(
                url,
                json={"properties": properties, "inputs": [{"id": oid} for oid in chunk]},
                headers=_headers(access_token),
                timeout=_TIMEOUT,
            )
        except Exception as exc:
            return out, str(exc)
        if resp.status_code not in (200, 207):
            return out, f"HTTP {resp.status_code}: {resp.text[:300]}"
        for row in resp.json().get("results") or []:
            if row.get("id"):
                out[str(row["id"])] = row.get("properties") or {}
    return out, None


def fetch_deal_stage_labels(access_token: str) -> dict[str, str]:
    """{deal stage id: label} across every deal pipeline; {} when unreadable."""
    try:
        resp = requests.get(
            f"{HUBSPOT_API_BASE}/crm/v3/pipelines/deals",
            headers=_headers(access_token),
            timeout=_TIMEOUT,
        )
        if resp.status_code != 200:
            logger.info("HubSpot deal pipelines returned HTTP %s", resp.status_code)
            return {}
        labels = {}
        for pipeline in resp.json().get("results") or []:
            for stage in pipeline.get("stages") or []:
                if stage.get("id"):
                    labels[str(stage["id"])] = stage.get("label") or str(stage["id"])
        return labels
    except Exception as exc:
        logger.info("Could not read HubSpot deal pipelines: %s", exc)
        return {}


# ---------------------------------------------------------------------------
# Snapshot building
# ---------------------------------------------------------------------------

def _parse_dt(value) -> datetime | None:
    """HubSpot sends ISO 8601 on reads and epoch milliseconds in webhooks."""
    text = str(value or "").strip()
    if not text:
        return None
    if text.isdigit():
        try:
            return datetime.fromtimestamp(int(text) / 1000, tz=utc)
        except (OverflowError, OSError, ValueError):
            return None
    parsed = parse_datetime(text)
    if parsed is None:
        day = parse_date(text[:10])
        return datetime(day.year, day.month, day.day, tzinfo=utc) if day else None
    return parsed.replace(tzinfo=utc) if timezone.is_naive(parsed) else parsed


def _iso(value: datetime | None) -> str | None:
    return value.astimezone(utc).isoformat() if value else None


def _decimal(value) -> Decimal | None:
    text = str(value or "").strip()
    if not text:
        return None
    try:
        return Decimal(text)
    except (InvalidOperation, ValueError):
        return None


def _is_true(value) -> bool:
    return str(value or "").strip().lower() == "true"


def _label(option_labels: dict, prop: str, value: str) -> str:
    return (option_labels.get(prop) or {}).get(value) or value


def _deal_row(deal_id: str, props: dict, stage_labels: dict) -> dict:
    stage_id = (props.get("dealstage") or "").strip()
    is_won = _is_true(props.get("hs_is_closed_won")) or stage_id.lower() == "closedwon"
    is_closed = is_won or _is_true(props.get("hs_is_closed")) or stage_id.lower() == "closedlost"
    amount = _decimal(props.get("amount"))
    return {
        "id": deal_id,
        "name": (props.get("dealname") or "").strip(),
        "stage": stage_labels.get(stage_id) or stage_id,
        "stage_id": stage_id,
        "pipeline": (props.get("pipeline") or "").strip(),
        "amount": str(amount) if amount is not None else None,
        "currency": (props.get("deal_currency_code") or "").strip(),
        "created_at": _iso(_parse_dt(props.get("createdate"))),
        "closed_at": _iso(_parse_dt(props.get("closedate"))),
        "is_won": is_won,
        "is_closed": is_closed,
    }


def _deal_fields(deal_ids: list[str], deals: dict[str, dict], stage_labels: dict) -> dict:
    rows = [_deal_row(did, deals[did], stage_labels) for did in deal_ids if did in deals]
    # Newest first; a deal without a create date sorts last.
    rows.sort(key=lambda row: row["created_at"] or "", reverse=True)

    fields = {
        "deal_ids": deal_ids,
        "deals": rows[:_MAX_DEALS_KEPT],
        "deal_outcome": "",
        "deal_created_at": None,
        "deal_stage": "",
        "deal_amount": None,
        "deal_currency": "",
        "closed_won": False,
        "closed_won_amount": None,
        "closed_won_at": None,
    }
    if not rows:
        return fields

    latest = rows[0]
    won = [row for row in rows if row["is_won"]]
    if won:
        outcome = "won"
    elif any(not row["is_closed"] for row in rows):
        outcome = "open"
    else:
        outcome = "lost"

    created = [row["created_at"] for row in rows if row["created_at"]]
    fields.update(
        {
            "deal_outcome": outcome,
            "deal_created_at": min(created) if created else None,
            "deal_stage": latest["stage"],
            "deal_amount": latest["amount"],
            "deal_currency": latest["currency"],
        }
    )
    if won:
        won_amounts = [_decimal(row["amount"]) for row in won]
        won_closed = [row["closed_at"] for row in won if row["closed_at"]]
        fields.update(
            {
                "closed_won": True,
                "closed_won_amount": str(sum((a for a in won_amounts if a is not None), Decimal("0"))),
                "closed_won_at": max(won_closed) if won_closed else None,
            }
        )
    return fields


def _meeting_fields(meeting_ids: list[str], meetings: dict[str, dict]) -> dict:
    rows = []
    for mid in meeting_ids:
        props = meetings.get(mid)
        if props is None:
            continue
        rows.append(
            {
                "id": mid,
                "title": (props.get("hs_meeting_title") or "").strip(),
                "start_at": _iso(_parse_dt(props.get("hs_meeting_start_time"))),
                "created_at": _iso(_parse_dt(props.get("hs_createdate"))),
                "outcome": (props.get("hs_meeting_outcome") or "").strip(),
            }
        )
    rows.sort(key=lambda row: row["start_at"] or row["created_at"] or "", reverse=True)

    booked = [row["created_at"] or row["start_at"] for row in rows if row["created_at"] or row["start_at"]]
    attended = [
        row["start_at"] for row in rows if row["outcome"].upper() == "COMPLETED" and row["start_at"]
    ]
    return {
        "meeting_count": len(rows),
        "latest_meeting": rows[0] if rows else None,
        "meeting_booked_at": min(booked) if booked else None,
        "meeting_attended_at": min(attended) if attended else None,
    }


def fetch_snapshots(
    access_token: str,
    contacts: dict[str, dict],
    *,
    stage_labels: dict | None = None,
    option_labels: dict | None = None,
) -> dict[str, dict]:
    """
    Build the sync-only snapshot for each contact.

    `contacts` maps a HubSpot contact id to that contact's `properties`
    (which must include lifecyclestage and hs_lead_status).
    """
    stage_labels = stage_labels or {}
    option_labels = option_labels or {}
    contact_ids = [str(cid) for cid in contacts]
    if not contact_ids:
        return {}

    unavailable: set[str] = set()

    def note_error(dataset: str, err: str | None) -> None:
        if err:
            unavailable.add(dataset)
            logger.info("HubSpot %s unavailable for this sync: %s", dataset, err[:300])

    deal_links, err = _batch_associations(access_token, "deals", contact_ids)
    note_error("deals", err)
    company_links, err = _batch_associations(
        access_token,
        "companies",
        contact_ids,
        primary_type_id=PRIMARY_COMPANY_ASSOCIATION_TYPE,
    )
    note_error("companies", err)
    meeting_links, err = _batch_associations(access_token, "meetings", contact_ids)
    note_error("meetings", err)

    deals: dict[str, dict] = {}
    if "deals" not in unavailable:
        deal_ids = list(dict.fromkeys(did for ids in deal_links.values() for did in ids))
        deals, err = _batch_read(access_token, "deals", deal_ids, DEAL_PROPERTIES)
        note_error("deals", err)

    companies: dict[str, dict] = {}
    if "companies" not in unavailable:
        company_ids = list(dict.fromkeys(ids[0] for ids in company_links.values() if ids))
        companies, err = _batch_read(access_token, "companies", company_ids, COMPANY_PROPERTIES)
        note_error("companies", err)

    meetings: dict[str, dict] = {}
    if "meetings" not in unavailable:
        meeting_ids = list(dict.fromkeys(mid for ids in meeting_links.values() for mid in ids))
        meetings, err = _batch_read(access_token, "meetings", meeting_ids, MEETING_PROPERTIES)
        note_error("meetings", err)

    synced_at = timezone.now().isoformat()
    snapshots = {}
    for cid, props in contacts.items():
        cid = str(cid)
        props = props or {}
        lifecycle = (props.get("lifecyclestage") or "").strip()
        lead_status = (props.get("hs_lead_status") or "").strip()

        company = None
        linked_companies = company_links.get(cid) or []
        if linked_companies and linked_companies[0] in companies:
            company_props = companies[linked_companies[0]]
            company = {
                "id": linked_companies[0],
                "name": (company_props.get("name") or "").strip(),
                "domain": (company_props.get("domain") or "").strip(),
            }

        snapshot = {
            "synced_at": synced_at,
            "contact_id": cid,
            "lifecycle_stage": _label(option_labels, "lifecyclestage", lifecycle),
            "lifecycle_stage_value": lifecycle,
            "lead_status": _label(option_labels, "hs_lead_status", lead_status),
            "lead_status_value": lead_status,
            "company": company,
            "unavailable": sorted(unavailable),
        }
        snapshot.update(_deal_fields(deal_links.get(cid) or [], deals, stage_labels))
        snapshot.update(_meeting_fields(meeting_links.get(cid) or [], meetings))
        snapshots[cid] = snapshot
    return snapshots


# ---------------------------------------------------------------------------
# Applying to a lead
# ---------------------------------------------------------------------------

def _merge_with_previous(snapshot: dict, previous: dict) -> dict:
    """Keep the previous values of any dataset this sync could not read."""
    merged = dict(snapshot)
    for dataset in snapshot.get("unavailable") or []:
        for field in _DATASET_FIELDS.get(dataset, []):
            if field in previous:
                merged[field] = previous[field]
            else:
                merged.pop(field, None)
    return merged


def _mirror_onto_contact(lead, snapshot: dict) -> None:
    from apps.leads.services.lifecycle import sync_crm_snapshot

    sync_crm_snapshot(
        lead,
        crm_lifecycle_stage=snapshot.get("lifecycle_stage") or "",
        meeting_booked_at=_parse_dt(snapshot.get("meeting_booked_at")),
        meeting_attended_at=_parse_dt(snapshot.get("meeting_attended_at")),
        deal_outcome=snapshot.get("deal_outcome") or "",
        deal_created_at=_parse_dt(snapshot.get("deal_created_at")),
        deal_stage=snapshot.get("deal_stage") or "",
        deal_amount=_decimal(snapshot.get("deal_amount")),
        closed_won_amount=_decimal(snapshot.get("closed_won_amount")),
        closed_won_at=_parse_dt(snapshot.get("closed_won_at")),
    )


def apply_snapshot_to_lead(lead, snapshot: dict | None) -> list[str]:
    """
    Store the snapshot on the lead, fill an empty company / website from the
    associated HubSpot company, and mirror lifecycle, meeting and deal state
    onto the workspace contact. Returns the changed lead field names.
    """
    if not snapshot:
        return []

    payload = dict(lead.raw_payload or {})
    snapshot = _merge_with_previous(snapshot, payload.get(SNAPSHOT_PAYLOAD_KEY) or {})
    payload[SNAPSHOT_PAYLOAD_KEY] = snapshot
    lead.raw_payload = payload
    changed = ["raw_payload"]

    company = snapshot.get("company") or {}
    if company.get("name") and not (lead.company or "").strip():
        lead.company = company["name"][:150]
        changed.append("company")
    if company.get("domain") and not (lead.website or "").strip():
        lead.website = f"https://{company['domain']}"[:500]
        changed.append("website")

    lead.save(update_fields=[*changed, "updated_at"])

    try:
        _mirror_onto_contact(lead, snapshot)
    except Exception:
        logger.exception("Could not mirror HubSpot CRM state onto the contact for lead %s", lead.id)
    return changed


def apply_status_changes(lead, changes: dict, option_labels: dict) -> bool:
    """
    A webhook changed the contact's lifecycle stage or lead status: update the
    stored snapshot and the workspace contact's CRM lifecycle. Returns True
    when something changed.
    """
    touched = [prop for prop in CONTACT_STATUS_PROPERTIES if prop in changes]
    if not touched:
        return False

    payload = dict(lead.raw_payload or {})
    snapshot = dict(payload.get(SNAPSHOT_PAYLOAD_KEY) or {})
    if "lifecyclestage" in changes:
        value = str(changes["lifecyclestage"] or "").strip()
        snapshot["lifecycle_stage_value"] = value
        snapshot["lifecycle_stage"] = _label(option_labels, "lifecyclestage", value)
    if "hs_lead_status" in changes:
        value = str(changes["hs_lead_status"] or "").strip()
        snapshot["lead_status_value"] = value
        snapshot["lead_status"] = _label(option_labels, "hs_lead_status", value)
    payload[SNAPSHOT_PAYLOAD_KEY] = snapshot
    lead.raw_payload = payload
    lead.save(update_fields=["raw_payload", "updated_at"])

    if "lifecyclestage" in changes:
        from apps.leads.services.lifecycle import sync_crm_snapshot

        try:
            sync_crm_snapshot(lead, crm_lifecycle_stage=snapshot["lifecycle_stage"])
        except Exception:
            logger.exception("Could not mirror HubSpot lifecycle onto the contact for lead %s", lead.id)
    return True


def enrich_synced_leads(
    access_token: str,
    pairs: list[tuple],
    *,
    property_map: dict,
    option_labels: dict | None = None,
    stage_labels: dict | None = None,
) -> list[str]:
    """
    After a page of HubSpot contacts has been upserted into leads, read our
    custom properties back onto each lead and apply the sync-only snapshot.

    `pairs` is [(lead, hubspot contact dict with "id" and "properties")].
    Returns error strings; one lead failing never stops the rest.
    """
    errors: list[str] = []
    contacts: dict[str, dict] = {}

    for lead, hs_contact in pairs:
        contact_id = str((hs_contact or {}).get("id") or "")
        props = (hs_contact or {}).get("properties") or {}
        if contact_id:
            contacts[contact_id] = props
        try:
            custom = hubspot_properties.extract_custom_values(props, property_map)
            changed = hubspot_properties.apply_custom_values_to_lead(lead, custom)
            if changed:
                lead.save(update_fields=[*dict.fromkeys(changed), "updated_at"])
        except Exception as exc:
            logger.exception("Could not apply HubSpot custom properties to lead %s", lead.id)
            errors.append(f"lead {lead.id}: {str(exc)[:200]}")

    if not contacts or not access_token:
        return errors

    try:
        snapshots = fetch_snapshots(
            access_token,
            contacts,
            stage_labels=stage_labels,
            option_labels=option_labels,
        )
    except Exception as exc:
        logger.exception("Could not read HubSpot CRM snapshot")
        errors.append(f"CRM snapshot: {str(exc)[:200]}")
        return errors

    for lead, hs_contact in pairs:
        contact_id = str((hs_contact or {}).get("id") or "")
        try:
            apply_snapshot_to_lead(lead, snapshots.get(contact_id))
        except Exception as exc:
            logger.exception("Could not apply HubSpot CRM snapshot to lead %s", lead.id)
            errors.append(f"lead {lead.id}: {str(exc)[:200]}")
    return errors
