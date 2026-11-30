"""Helpers for chat-style lead notes (+ legacy lead.notes sync)."""

from __future__ import annotations

from django.db.models import Count

from apps.leads.models.note import LeadNote


def serialize_latest_note(note: LeadNote | None) -> dict | None:
    if note is None:
        return None
    return {
        "id": str(note.id),
        "body": note.body or "",
        "created_at": note.created_at,
        "updated_at": note.updated_at,
    }


def attach_lead_note_previews(leads) -> None:
    """
    Attach notes_count + latest_note onto lead instances for list serialization.

    Sets ``_notes_count`` and ``_latest_note`` (LeadNote | None) on each lead.
    """
    leads = list(leads or [])
    if not leads:
        return

    lead_ids = [lead.id for lead in leads]
    counts = dict(
        LeadNote.objects.filter(lead_id__in=lead_ids)
        .values("lead_id")
        .annotate(c=Count("id"))
        .values_list("lead_id", "c")
    )
    # Newest first per lead; first sighting wins.
    latest_by_lead: dict = {}
    for note in (
        LeadNote.objects.filter(lead_id__in=lead_ids)
        .order_by("lead_id", "-created_at")
        .only("id", "lead_id", "body", "created_at", "updated_at")
    ):
        if note.lead_id not in latest_by_lead:
            latest_by_lead[note.lead_id] = note

    for lead in leads:
        lead._notes_count = int(counts.get(lead.id, 0) or 0)
        lead._latest_note = latest_by_lead.get(lead.id)


def update_lead_note_body(*, note: LeadNote, body: str, sync_legacy: bool = True) -> LeadNote:
    """Update note body; when it is the only note, keep legacy lead.notes in sync."""
    text = (body or "").strip()
    note.body = text
    note.save(update_fields=["body", "updated_at"])

    if sync_legacy:
        lead = note.lead
        sibling_count = LeadNote.objects.filter(lead_id=lead.id).count()
        if sibling_count <= 1:
            lead.notes = text
            lead.save(update_fields=["notes", "updated_at"])

    return note


def add_lead_note(
    *,
    lead,
    body: str,
    created_by=None,
    mentioned_user_ids=None,
    sync_legacy: bool = True,
):
    """
    Create a LeadNote. Optionally append to legacy lead.notes for scoring/CRM.
    Returns the LeadNote, or None if body is empty and no mentions.
    """
    text = (body or "").strip()
    mentions = list(mentioned_user_ids or [])
    if not text and not mentions:
        return None

    note = LeadNote.objects.create(
        lead=lead,
        body=text,
        mentioned_user_ids=mentions,
        created_by=created_by,
    )

    if sync_legacy and text:
        existing = (lead.notes or "").strip()
        if not existing:
            lead.notes = text
        elif text not in existing:
            lead.notes = f"{existing}\n\n{text}"
        else:
            return note
        lead.save(update_fields=["notes", "updated_at"])

    return note


def seed_lead_note_from_legacy(*, lead, created_by=None):
    """If lead has legacy notes text and no thread notes yet, seed one."""
    body = (lead.notes or "").strip()
    if not body:
        return None
    if LeadNote.objects.filter(lead=lead).exists():
        return None
    return LeadNote.objects.create(
        lead=lead,
        body=body,
        created_by=created_by,
    )


def sync_legacy_notes_to_thread(*, lead, created_by=None):
    """
    Keep the notes thread aligned with lead.notes from the create/edit form.

    - No thread notes: seed one from lead.notes
    - Exactly one thread note: update its body
    - Multiple thread notes: leave the thread alone (overview is source of truth)
    """
    body = (lead.notes or "").strip()
    notes = list(LeadNote.objects.filter(lead=lead).order_by("created_at")[:2])
    if not notes:
        if not body:
            return None
        return LeadNote.objects.create(
            lead=lead,
            body=body,
            created_by=created_by,
        )
    if len(notes) == 1:
        note = notes[0]
        if (note.body or "").strip() == body:
            return note
        note.body = body
        note.save(update_fields=["body", "updated_at"])
        return note
    return None
