from django.utils import timezone

from apps.leads.models import Lead, Person
from apps.leads.services.person_identity import (
    resolve_person_by_linkedin_url,
    sync_person_linkedin_url,
)
from apps.integrations.services.apollo_mapping import parse_employee_count
from apps.pre_event_signals.models import SocialSignal
from apps.pre_event_signals.services.signal_lead_context import (
    build_pre_event_context,
    persist_pre_event_context_on_lead,
)


def _split_name(full_name: str) -> tuple[str, str]:
    parts = (full_name or "").strip().split(" ", 1)
    first = parts[0] if parts else "Unknown"
    last = parts[1] if len(parts) > 1 else ""
    return first, last


def _twitter_url(handle: str) -> str:
    clean = (handle or "").lstrip("@").strip()
    if not clean:
        return ""
    if clean.startswith("http"):
        return clean
    return f"https://twitter.com/{clean}"


def _get_or_create_person_for_signal(signal: SocialSignal, workspace) -> Person:
    if signal.person_id:
        return signal.person

    if signal.social_profile_url and signal.platform == SocialSignal.Platform.LINKEDIN:
        person = resolve_person_by_linkedin_url(
            signal.social_profile_url,
            workspace=workspace,
        )
        if person:
            return person

    name = signal.social_name or signal.social_handle or "Unknown"
    linkedin_url = (
        signal.social_profile_url
        if signal.platform == SocialSignal.Platform.LINKEDIN
        else ""
    )
    return Person.objects.create(
        full_name=name,
        current_title=(signal.social_headline or "")[:255],
        linkedin_url=linkedin_url,
    )


def convert_signal_to_lead(
    signal: SocialSignal,
    workspace,
    event,
    approved_by,
    *,
    trigger_enrichment: bool = True,
    require_enriched: bool = True,
) -> Lead:
    """Approve a signal and create or link an event lead."""
    if signal.lead_id:
        return signal.lead

    if require_enriched and signal.review_status != SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW:
        raise ValueError("Signal must be enriched before converting to a lead.")

    if signal.author_kind == SocialSignal.AuthorKind.COMPANY:
        raise ValueError("Company signals cannot be converted to leads.")

    if signal.person_id:
        existing = Lead.objects.filter(
            person=signal.person,
            event=event,
            workspace=workspace,
        ).first()
        if existing:
            _link_signal_to_lead(signal, existing, approved_by)
            return existing

    if signal.social_profile_url:
        existing = Lead.objects.filter(
            event=event,
            workspace=workspace,
            linkedin_url=signal.social_profile_url,
        ).select_related("person").first()
        if existing:
            signal.person = existing.person
            _link_signal_to_lead(signal, existing, approved_by)
            return existing

    person = _get_or_create_person_for_signal(signal, workspace)
    first_name, last_name = _split_name(signal.social_name or signal.social_handle)

    enrichment = signal.enrichment_data or {}
    enriched_email = enrichment.get("email") or ""
    enriched_phone = enrichment.get("phone") or ""
    enriched_company = enrichment.get("company") or ""
    enriched_title = enrichment.get("job_title") or ""
    enriched_industry = enrichment.get("industry") or ""
    enriched_website = enrichment.get("website") or ""
    enriched_city = enrichment.get("city") or ""
    enriched_country = enrichment.get("country") or ""
    enriched_company_size = enrichment.get("company_size") or None
    enriched_annual_revenue = enrichment.get("annual_revenue") or None
    employee_count = parse_employee_count(enrichment.get("employee_count"))

    pre_event_context = build_pre_event_context(signal)
    notes = (
        f"Pre-event signal: {signal.signal_type.replace('_', ' ')} on "
        f"{signal.platform} (score {signal.signal_score}). "
        "Full post and enrichment details are in the Pre-event signals section."
    )

    lead = Lead.objects.create(
        workspace=workspace,
        event=event,
        person=person,
        event_name=event.name,
        event_date=event.start_date,
        first_name=first_name,
        last_name=last_name,
        display_name=signal.social_name or signal.social_handle,
        job_title=(enriched_title or signal.social_headline or "")[:150],
        email=enriched_email or None,
        phone=enriched_phone or None,
        company=enriched_company[:255] if enriched_company else "",
        website=enriched_website[:255] if enriched_website else "",
        industry=enriched_industry[:100] if enriched_industry else "",
        city=enriched_city[:100] if enriched_city else "",
        country=enriched_country[:100] if enriched_country else "",
        company_size=enriched_company_size,
        annual_revenue=enriched_annual_revenue,
        employee_count=employee_count,
        linkedin_url=(
            enrichment.get("linkedin_url")
            or signal.social_profile_url
            if signal.platform == SocialSignal.Platform.LINKEDIN
            else ""
        ),
        twitter_url=(
            enrichment.get("twitter_url")
            or _twitter_url(signal.social_handle)
            if signal.platform == SocialSignal.Platform.TWITTER
            else ""
        ),
        source="pre_event_signal",
        captured_by=approved_by,
        workspace_assignment_source="explicit",
        event_interest_level="warm" if signal.signal_score >= 60 else "cold",
        lead_score=None,
        notes=notes,
        raw_payload={
            "pre_event_signal_id": str(signal.id),
            "signal_type": signal.signal_type,
            "platform": signal.platform,
            "signal_score": signal.signal_score,
            "pre_event_signal_score": signal.signal_score,
            "pre_event_context": pre_event_context,
            "pre_event_signals": [pre_event_context],
            "enrichment": enrichment or {"status": "pending"},
        },
    )

    signal.person = person
    if lead.linkedin_url:
        sync_person_linkedin_url(person, lead.linkedin_url)
    _link_signal_to_lead(signal, lead, approved_by)

    from apps.leads.services.lead_scoring import recompute_and_persist_lead_scores

    recompute_and_persist_lead_scores(lead, workspace=workspace, event=event)

    already_enriched = enrichment.get("status") == "completed"
    if trigger_enrichment and not already_enriched:
        from apps.pre_event_signals.tasks import enrich_signal_lead

        enrich_signal_lead.delay(str(lead.id), str(signal.id))

    return lead


def _link_signal_to_lead(signal: SocialSignal, lead: Lead, approved_by) -> None:
    signal.lead = lead
    signal.review_status = SocialSignal.ReviewStatus.APPROVED
    signal.reviewed_by = approved_by
    signal.reviewed_at = timezone.now()
    signal.save(
        update_fields=[
            "lead_id",
            "person_id",
            "review_status",
            "reviewed_by_id",
            "reviewed_at",
        ]
    )
    persist_pre_event_context_on_lead(lead, signal)


def bulk_approve(
    event,
    workspace,
    approved_by,
    *,
    min_score: int | None = None,
    signal_ids: list | None = None,
    enriched_only: bool = True,
) -> int:
    qs = SocialSignal.objects.filter(
        event=event,
        workspace=workspace,
    )
    if enriched_only:
        qs = qs.filter(review_status=SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW)
    if min_score is not None:
        qs = qs.filter(signal_score__gte=min_score)
    if signal_ids:
        qs = qs.filter(id__in=signal_ids)

    count = 0
    for signal in qs.select_related("person", "lead"):
        if signal.author_kind == SocialSignal.AuthorKind.COMPANY:
            continue
        try:
            convert_signal_to_lead(
                signal,
                workspace,
                event,
                approved_by,
                trigger_enrichment=False,
            )
            count += 1
        except ValueError:
            continue
    return count
