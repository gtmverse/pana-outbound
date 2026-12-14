"""Unified CRM contact → Lead/Person upsert."""

from __future__ import annotations

import logging
from typing import Any, Callable

from apps.integrations.services.crm_sync.types import CanonicalContact, UpsertBatchResult

logger = logging.getLogger(__name__)

# Maps integration provider_key to Lead.source / matched_crm_provider values
# (matched_crm_provider records which CRM a lead is linked to).
PROVIDER_LEAD_SOURCE: dict[str, str] = {
    'hubspot': 'hubspot',
    'pipedrive': 'pipedrive',
    'salesforce': 'salesforce',
}

def prefer_incoming_text(incoming, existing, *, default='', ignore=()):
    """Use the incoming text when it is a real value. Otherwise keep what is stored."""
    ignored = {str(item).strip().lower() for item in ignore if str(item).strip()}
    incoming_text = '' if incoming is None else str(incoming).strip()
    existing_text = '' if existing is None else str(existing).strip()
    if incoming_text and incoming_text.lower() not in ignored:
        return incoming_text
    if existing_text:
        return existing_text
    return default


def claim_provider_on_lead(lead, provider_key: str, crm_id: str | None) -> None:
    """
    Link this provider on the lead without taking the id slot from another CRM.

    A blank channel can be claimed. A form contact with no channel yet is linked
    so the next sync updates the same row.
    """
    channel = (lead.matched_crm_provider or '').strip().lower()
    if channel not in ('', (provider_key or '').strip().lower()):
        return
    lead.matched_crm_provider = provider_key
    crm_id = (crm_id or '').strip()
    if crm_id:
        lead.matched_crm_id = crm_id


def find_lead_by_workspace_email(workspace_id, email):
    """Oldest lead in the workspace with this email. The original capture wins."""
    from apps.leads.services.lead_dedup import lead_email_match_q, normalize_lead_email
    from apps.leads.models import Lead

    normalized = normalize_lead_email(email)
    if not workspace_id or not normalized:
        return None
    return (
        Lead.objects.filter(workspace_id=workspace_id)
        .filter(lead_email_match_q(normalized))
        .order_by('captured_at')
        .first()
    )


def find_existing_crm_lead(workspace_id, provider_key: str, contact: CanonicalContact):
    """Find an existing lead by CRM id or email within the workspace."""
    from apps.leads.models import Lead

    crm_id = (contact.crm_id or '').strip()
    if crm_id:
        lead = Lead.objects.filter(
            workspace_id=workspace_id,
            matched_crm_id=crm_id,
        ).first()
        if lead:
            return lead

    email = contact.normalized_email
    if email:
        # Same person from a form, Calendly, or another CRM — update that contact.
        return find_lead_by_workspace_email(workspace_id, email)

    return None


def _ensure_person(contact: CanonicalContact, display_name: str):
    from apps.leads.services.person_merge import get_or_create_person_by_email

    email = contact.normalized_email
    person, _ = get_or_create_person_by_email(
        email,
        defaults={
            'full_name': display_name or email,
            'current_company': contact.company or '',
            'current_title': contact.job_title or '',
        },
    )
    if contact.display_name or contact.company or contact.job_title:
        person.full_name = prefer_incoming_text(
            contact.display_name,
            person.full_name,
            default=person.full_name or email,
            ignore=('unknown', email),
        )
        person.current_company = prefer_incoming_text(contact.company, person.current_company)
        person.current_title = prefer_incoming_text(contact.job_title, person.current_title)
        person.save(update_fields=['full_name', 'current_company', 'current_title', 'updated_at'])
    return person


def _sync_source_label(provider_key: str) -> str:
    labels = {
        'hubspot': 'HubSpot',
        'pipedrive': 'Pipedrive',
        'salesforce': 'Salesforce',
        'zoho-crm': 'Zoho CRM',
        'attio': 'Attio',
        'microsoft-dynamics-365': 'Microsoft Dynamics',
    }
    return labels.get(provider_key, (provider_key or 'CRM').replace('-', ' ').title())


def _apply_contact_to_lead(
    lead,
    contact: CanonicalContact,
    user,
    provider_key: str,
    workspace_id=None,
) -> None:
    from apps.leads.services.lead_activity_log import log_contact_sync, snapshot_lead_fields

    before = snapshot_lead_fields(lead)
    channel_before = (lead.matched_crm_provider or '').strip()
    crm_before = (lead.matched_crm_id or '').strip()
    if workspace_id and not lead.workspace_id:
        from apps.workspaces.models import Workspace
        lead.workspace = Workspace.objects.get(id=workspace_id)

    if not lead.workspace_assignment_source:
        lead.workspace_assignment_source = 'explicit'
    claim_provider_on_lead(lead, provider_key, contact.crm_id)
    if user and not lead.captured_by_id:
        lead.captured_by = user
    email = contact.normalized_email or ''
    lead.first_name = prefer_incoming_text(
        contact.first_name, lead.first_name, default='Unknown', ignore=('unknown',),
    )
    lead.last_name = prefer_incoming_text(contact.last_name, lead.last_name)
    lead.display_name = prefer_incoming_text(
        contact.display_name,
        lead.display_name,
        default=lead.first_name or 'Unknown',
        ignore=('unknown', email),
    )
    if email:
        lead.email = email
    lead.company = prefer_incoming_text(contact.company, lead.company)
    lead.job_title = prefer_incoming_text(contact.job_title, lead.job_title)
    lead.phone = prefer_incoming_text(contact.phone, lead.phone)
    lead.country = prefer_incoming_text(contact.country, lead.country)
    lead.city = prefer_incoming_text(contact.city, lead.city)
    lead.website = prefer_incoming_text(contact.website, lead.website)
    lead.linkedin_url = prefer_incoming_text(contact.linkedin_url, lead.linkedin_url)
    payload = dict(lead.raw_payload or {})
    payload.update({
        'crm_sync': True,
        'crm_provider': provider_key,
        'crm_id': contact.crm_id,
    })
    lead.raw_payload = payload
    channel_after = (lead.matched_crm_provider or "").strip()
    crm_after = (lead.matched_crm_id or "").strip()
    newly_linked = (not channel_before and bool(channel_after)) or (
        not crm_before and bool(crm_after)
    )
    lead.save()
    log_contact_sync(
        lead,
        user=user,
        source_label=_sync_source_label(provider_key),
        before=before,
        force=newly_linked,
    )


def _build_lead_create_kwargs(
    contact: CanonicalContact,
    user,
    person,
    provider_key: str,
    workspace_id=None,
) -> dict[str, Any]:
    from apps.leads.services.lead_status_service import get_default_status_slug
    from apps.workspaces.models import Workspace

    source = PROVIDER_LEAD_SOURCE.get(provider_key, 'crm')
    email = contact.normalized_email
    ws_id = workspace_id
    workspace = Workspace.objects.get(id=ws_id)
    # Use workspace default (usually "new"), not Lead model default "qualified".
    lead_status = get_default_status_slug(ws_id)
    return {
        'workspace': workspace,
        'workspace_assignment_source': 'explicit',
        'person': person,
        'matched_crm_provider': provider_key,
        'source': source,
        'status': lead_status,
        'captured_by': user,
        'first_name': contact.first_name or 'Unknown',
        'last_name': contact.last_name or '',
        'display_name': contact.display_name or contact.first_name or email or 'Unknown',
        'email': email,
        'company': contact.company or '',
        'job_title': contact.job_title or '',
        'phone': contact.phone or '',
        'country': contact.country or '',
        'city': contact.city or '',
        'website': contact.website or '',
        'linkedin_url': contact.linkedin_url or '',
        'matched_crm_id': contact.crm_id,
        'raw_payload': {
            'crm_sync': True,
            'crm_provider': provider_key,
            'crm_id': contact.crm_id,
        },
    }


def upsert_contacts_batch(
    *,
    workspace_id,
    provider_key: str,
    user,
    contacts: list[CanonicalContact],
    require_email: bool = True,
    skip_existing: bool = False,
    on_upserted: Callable[[list[tuple[Any, CanonicalContact]]], list[str] | None] | None = None,
) -> UpsertBatchResult:
    """
    Upsert a batch of canonical contacts into Lead/Person rows.

    `on_upserted`, when given, is called once with every (lead, contact) pair
    created or updated in the batch - for provider-specific fields the
    canonical contact does not carry. It returns error strings, if any.
    """
    from apps.leads.models import Lead

    result = UpsertBatchResult()
    upserted: list[tuple[Any, CanonicalContact]] = []

    for contact in contacts:
        try:
            email = contact.normalized_email
            if require_email and not email:
                result.skipped += 1
                continue

            if not email:
                email = f'{provider_key}-{contact.crm_id}@noemail.local'
                contact = CanonicalContact(
                    crm_id=contact.crm_id,
                    email=email,
                    first_name=contact.first_name,
                    last_name=contact.last_name,
                    display_name=contact.display_name,
                    phone=contact.phone,
                    company=contact.company,
                    job_title=contact.job_title,
                    country=contact.country,
                    city=contact.city,
                    website=contact.website,
                    linkedin_url=contact.linkedin_url,
                    crm_object_type=contact.crm_object_type,
                    modified_at=contact.modified_at,
                    raw=contact.raw,
                )

            display_name = (
                contact.display_name
                or f'{contact.first_name} {contact.last_name}'.strip()
                or contact.normalized_email
                or 'Unknown'
            )
            person = _ensure_person(contact, display_name)
            existing = find_existing_crm_lead(workspace_id, provider_key, contact)

            if existing:
                if skip_existing:
                    result.skipped += 1
                    continue
                _apply_contact_to_lead(
                    existing, contact, user, provider_key, workspace_id=workspace_id
                )
                upserted.append((existing, contact))
                result.updated += 1
            else:
                lead = Lead.objects.create(
                    **_build_lead_create_kwargs(
                        contact, user, person, provider_key, workspace_id=workspace_id
                    ),
                )
                from apps.leads.services.lead_activity_log import log_lead_created

                log_lead_created(
                    lead,
                    user=user,
                    via=_sync_source_label(provider_key),
                )
                upserted.append((lead, contact))
                result.created += 1
        except Exception as exc:
            logger.exception(
                'CRM upsert failed provider=%s crm_id=%s',
                provider_key,
                contact.crm_id,
            )
            result.failed += 1
            if len(result.errors) < 20:
                result.errors.append(str(exc)[:500])

    if on_upserted and upserted:
        try:
            hook_errors = on_upserted(upserted) or []
        except Exception as exc:
            logger.exception('CRM post-upsert hook failed provider=%s', provider_key)
            hook_errors = [str(exc)]
        for err in hook_errors:
            if len(result.errors) < 20:
                result.errors.append(str(err)[:500])

    return result
