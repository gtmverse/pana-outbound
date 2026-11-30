"""Background jobs for lead enrichment."""

from __future__ import annotations

import logging

from celery import shared_task

logger = logging.getLogger(__name__)

SCAN_CAPTURE_SOURCES = frozenset({"ocr", "business_card"})


def lead_has_profile_photo_match_keys(lead) -> bool:
    """True when Apollo People Match has enough identity hints."""
    email = (lead.email or "").strip()
    if email:
        return True
    first = (lead.first_name or "").strip()
    company = (lead.company or "").strip()
    return bool(first and company)


def schedule_lead_profile_photo_enrichment(lead) -> None:
    """
    Queue Apollo profile-photo enrichment for scan-captured leads.
    Does not change OCR API responses — runs after lead create/recapture.
    """
    if (lead.profile_image_url or "").strip():
        return
    if lead.source not in SCAN_CAPTURE_SOURCES:
        return
    if not lead_has_profile_photo_match_keys(lead):
        return

    from django.db import transaction

    from apps.leads.tasks import enrich_lead_profile_photo

    lead_id = str(lead.id)
    transaction.on_commit(lambda: enrich_lead_profile_photo.delay(lead_id))


@shared_task(name="apps.leads.tasks.enrich_lead_profile_photo")
def enrich_lead_profile_photo(lead_id: str) -> dict:
    from apps.leads.models import Lead
    from apps.leads.services.enrichment import (
        enrich_lead_profile_photo_only,
        set_lead_enrichment_status,
    )

    try:
        lead = Lead.objects.select_related("workspace", "person").get(id=lead_id)
    except Lead.DoesNotExist:
        return {"lead_id": lead_id, "status": "failed", "reason": "not_found"}

    if (lead.profile_image_url or "").strip():
        return {"lead_id": lead_id, "status": "skipped", "reason": "already_has_photo"}

    if lead.source not in SCAN_CAPTURE_SOURCES:
        return {"lead_id": lead_id, "status": "skipped", "reason": "source_not_scanned"}

    if not lead_has_profile_photo_match_keys(lead):
        return {"lead_id": lead_id, "status": "skipped", "reason": "no_match_keys"}

    set_lead_enrichment_status(lead, {"status": "in_progress", "kind": "profile_photo"})

    try:
        result = enrich_lead_profile_photo_only(lead)
        result = {**result, "kind": "profile_photo"}
    except Exception as exc:
        logger.exception("Profile photo enrichment failed for lead %s", lead_id)
        result = {"status": "failed", "reason": str(exc), "kind": "profile_photo"}

    set_lead_enrichment_status(lead, result)
    return {"lead_id": lead_id, **result}


def lead_has_email_match_keys(lead) -> bool:
    """First Name + Company is enough for Apollo to look up the email."""
    from apps.leads.services.lead_dedup import lead_identity_key

    return bool(lead_identity_key(lead.first_name, lead.company))


# Apollo People Match is rate limited; spread a large import's lookups out.
EMAIL_ENRICH_PER_SECOND = 5


def _schedule_rate_limited(task, lead_ids, label: str) -> int:
    """Queue ``task(lead_id)`` per lead after commit, EMAIL_ENRICH_PER_SECOND/s."""
    from django.db import transaction

    ids = [str(lead_id) for lead_id in lead_ids]
    if not ids:
        return 0

    def _enqueue():
        for index, lead_id in enumerate(ids):
            try:
                task.apply_async(
                    args=[lead_id],
                    countdown=index // EMAIL_ENRICH_PER_SECOND,
                )
            except Exception:
                logger.exception("Failed to enqueue %s for lead %s", label, lead_id)

    transaction.on_commit(_enqueue)
    return len(ids)


def schedule_missing_email_enrichment(lead_ids) -> int:
    """
    Queue an email lookup for each lead, after the current transaction commits.
    Returns how many were queued. The caller decides which leads lack an email.
    """
    return _schedule_rate_limited(enrich_lead_email_async, lead_ids, "email enrichment")


def lead_has_enrich_match_keys(lead) -> bool:
    """Enough identity for Apollo People Match: email, LinkedIn, or name + company."""
    if (lead.email or "").strip() or (lead.linkedin_url or "").strip():
        return True
    name = (lead.first_name or "").strip() or (lead.display_name or "").strip()
    return bool(name and (lead.company or "").strip())


def schedule_lead_enrichment(lead_ids) -> int:
    """Queue a full (same as the per-lead Enrich button) enrichment per lead."""
    return _schedule_rate_limited(enrich_lead_async, lead_ids, "enrichment")


@shared_task(
    name="apps.leads.tasks.enrich_lead_async",
    time_limit=120,
    soft_time_limit=90,
)
def enrich_lead_async(lead_id: str) -> dict:
    """Bulk Enrich: the per-lead Enrich, run in the background."""
    from apps.leads.models import Lead
    from apps.leads.services.enrichment import enrich_lead, set_lead_enrichment_status

    try:
        lead = Lead.objects.select_related("workspace", "person").get(id=lead_id)
    except Lead.DoesNotExist:
        return {"lead_id": lead_id, "status": "failed", "reason": "not_found"}

    set_lead_enrichment_status(lead, {"status": "in_progress", "kind": "bulk"})
    try:
        result = enrich_lead(lead, workspace=lead.workspace)
        result = {**result, "kind": "bulk"}
    except Exception as exc:
        logger.exception("Bulk enrichment failed for lead %s", lead_id)
        result = {"status": "failed", "reason": str(exc), "kind": "bulk"}

    lead.refresh_from_db()
    set_lead_enrichment_status(lead, result)
    return {"lead_id": str(lead.id), **result}


@shared_task(
    name="apps.leads.tasks.enrich_lead_email_async",
    time_limit=120,
    soft_time_limit=90,
)
def enrich_lead_email_async(lead_id: str) -> dict:
    """Find a missing email from First Name + Company; updates the same lead."""
    from apps.leads.models import Lead
    from apps.leads.services.enrichment import enrich_lead, set_lead_enrichment_status

    try:
        lead = Lead.objects.select_related("workspace", "person").get(id=lead_id)
    except Lead.DoesNotExist:
        return {"lead_id": lead_id, "status": "failed", "reason": "not_found"}

    if (lead.email or "").strip():
        return {"lead_id": lead_id, "status": "skipped", "reason": "already_has_email"}
    if not lead_has_email_match_keys(lead):
        return {"lead_id": lead_id, "status": "skipped", "reason": "no_match_keys"}

    set_lead_enrichment_status(lead, {"status": "in_progress", "kind": "email"})
    try:
        # focus="email" persists the email only, so imported fields stay as uploaded.
        result = enrich_lead(lead, workspace=lead.workspace, focus="email")
        result = {**result, "kind": "email"}
    except Exception as exc:
        logger.exception("Email enrichment failed for lead %s", lead_id)
        result = {"status": "failed", "reason": str(exc), "kind": "email"}

    lead.refresh_from_db()
    set_lead_enrichment_status(lead, result)
    return {"lead_id": str(lead.id), **result}


@shared_task(name="apps.leads.tasks.process_due_lead_follow_up_reminders")
def process_due_lead_follow_up_reminders() -> dict:
    """Celery Beat: notify assignees when lead follow-up reminders are due."""
    from apps.leads.services.lead_follow_up_reminders import (
        process_due_lead_follow_up_reminders as _process,
    )

    try:
        result = _process()
        logger.info(
            "Lead follow-up reminders: emitted=%s skipped=%s",
            result.get("emitted"),
            result.get("skipped"),
        )
        return result
    except Exception:
        logger.exception("Lead follow-up reminder processing failed")
        raise


@shared_task(
    name="apps.leads.tasks.process_lead_card_scan_item",
    time_limit=180,
    soft_time_limit=150,
)
def process_lead_card_scan_item(item_id: str) -> dict:
    """OCR one bulk-scan card image and create/recapture the lead."""
    from apps.leads.services.lead_card_scan_service import process_scan_item

    try:
        return process_scan_item(item_id)
    except Exception:
        logger.exception("Unexpected error processing card scan item %s", item_id)
        raise


@shared_task(
    name="apps.leads.tasks.enrich_lead_full_async",
    time_limit=120,
    soft_time_limit=90,
)
def enrich_lead_full_async(lead_id: str) -> dict:
    """Full Apollo enrichment for opt-in bulk scan / manual enrich queues."""
    from apps.leads.models import Lead
    from apps.leads.services.enrichment import enrich_lead, set_lead_enrichment_status

    try:
        lead = Lead.objects.select_related("workspace", "person").get(id=lead_id)
    except Lead.DoesNotExist:
        return {"lead_id": lead_id, "status": "failed", "reason": "not_found"}

    set_lead_enrichment_status(lead, {"status": "in_progress", "kind": "full"})
    try:
        result = enrich_lead(lead, workspace=lead.workspace)
        result = {**result, "kind": "full"}
        # Enrich may merge a provisional lead into another; refresh survivor.
        survivor_id = result.get("lead_id") or lead_id
        try:
            lead = Lead.objects.select_related("workspace", "person").get(
                id=survivor_id
            )
        except Lead.DoesNotExist:
            return {"lead_id": survivor_id, **result}
    except Exception as exc:
        logger.exception("Full enrichment failed for lead %s", lead_id)
        result = {"status": "failed", "reason": str(exc), "kind": "full"}

    set_lead_enrichment_status(lead, result)
    return {"lead_id": str(lead.id), **result}


@shared_task(name="apps.leads.tasks.score_new_lead")
def score_new_lead(lead_id: str) -> dict:
    """Compute ICP + AI scores for a lead that has none yet (e.g. created by a form or import)."""
    from apps.leads.models import Lead
    from apps.leads.services.lead_scoring import recompute_and_persist_lead_scores

    lead = Lead.objects.select_related("workspace", "event").filter(pk=lead_id).first()
    if lead is None or lead.lead_score is not None or lead.ai_lead_score is not None:
        return {"skipped": True}
    try:
        scores = recompute_and_persist_lead_scores(lead, workspace=lead.workspace, event=lead.event)
    except Exception:
        logger.exception("Scoring new lead %s failed", lead_id)
        return {"error": True}
    return {"ai_lead_score": scores.get("ai_lead_score")}
