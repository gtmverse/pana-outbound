"""
Attio OAuth and CRM sync service.
- Build auth URL, exchange code for tokens, refresh tokens.
- Fetch contacts (paginated) and sync to Lead/Person with source='crm'.
- Two-way sync: push lead changes back to Attio + webhook handler.
"""
import hashlib
import hmac
import logging
import threading
import requests
from urllib.parse import urlencode, urlparse
from django.conf import settings
from django.utils import timezone
from datetime import timedelta

from apps.integrations.services import attio_attributes

logger = logging.getLogger(__name__)

_webhook_processing = threading.local()


def is_processing_webhook() -> bool:
    """Return True when the current thread is inside a webhook handler.
    Use this in post_save signals to skip pushing changes back to Attio
    that originated from an inbound webhook (prevent feedback loops).
    """
    return bool(getattr(_webhook_processing, "active", False))

ATTIO_AUTH_BASE = "https://app.attio.com/authorize"
ATTIO_TOKEN_URL = "https://app.attio.com/oauth/token"
ATTIO_API_BASE = "https://api.attio.com/v2"


def get_client_id():
    return getattr(settings, "ATTIO_CLIENT_ID", None)


def get_client_secret():
    return getattr(settings, "ATTIO_CLIENT_SECRET", None)


def get_redirect_uri():
    return getattr(settings, "ATTIO_REDIRECT_URI", None)


def generate_auth_url(redirect_uri, state):
    client_id = get_client_id()
    if not client_id:
        return None
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "state": state,
        "response_type": "code",
        # object_configuration:read-write is what lets us create the custom
        # People attributes (Lead Source, Event Lead Tags, ...) during connect,
        # and archive the ones we no longer use. Read-only object configuration
        # makes every attribute create 403.
        "scope": (
            "record_permission:read-write "
            "object_configuration:read-write "
            "webhook:read-write"
        ),
    }
    return f"{ATTIO_AUTH_BASE}?{urlencode(params)}"


def exchange_code_for_tokens(code, redirect_uri):
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Attio credentials not configured"

    payload = {
        "grant_type": "authorization_code",
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
        "code": code,
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    try:
        resp = requests.post(
            ATTIO_TOKEN_URL,
            data=payload,
            headers=headers,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        return resp.json(), None
    except Exception as e:
        return None, str(e)


def refresh_tokens(integration):
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Attio credentials not configured"
    refresh_token = integration.refresh_token
    if not refresh_token:
        return None, "No refresh token"

    payload = {
        "grant_type": "refresh_token",
        "client_id": client_id,
        "client_secret": client_secret,
        "refresh_token": refresh_token,
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    try:
        resp = requests.post(
            ATTIO_TOKEN_URL,
            data=payload,
            headers=headers,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        
        integration.access_token_encrypted = integration.encrypt_token(data["access_token"])
        if data.get("refresh_token"):
            integration.refresh_token_encrypted = integration.encrypt_token(data["refresh_token"])
        expires_in = int(data.get("expires_in", 3600))
        integration.expires_at = timezone.now() + timedelta(seconds=expires_in)
        integration.save(update_fields=["access_token_encrypted", "refresh_token_encrypted", "expires_at", "updated_at"])
        return data["access_token"], None
    except Exception as e:
        return None, str(e)


def get_valid_access_token(integration):
    if integration.expires_at and timezone.now() + timedelta(minutes=5) < integration.expires_at:
        return integration.access_token, None
    if integration.refresh_token:
        return refresh_tokens(integration)
    return integration.access_token, None

def get_people_attributes(access_token: str) -> list[str]:
    """Retrieve all available attribute api_slugs for the people object in Attio."""
    return [
        attr.get("api_slug")
        for attr in attio_attributes.list_people_attributes(access_token)
        if attr.get("api_slug")
    ]


def _connection_of(integration):
    """Underlying Connection for an OAuth adapter (or the Connection itself)."""
    return getattr(integration, "connection", integration)


def resolve_custom_attribute_slugs(integration, access_token, available_attributes=None):
    """
    Return (slug_map, available_attributes) for our custom attributes.

    Connections made before attribute provisioning existed - or workspaces
    where someone deleted an attribute - are healed here by provisioning on
    demand, so pushes always have somewhere to write.

    Callers that already fetched the people attributes pass them in and get a
    re-provision when one of ours has gone missing. Callers that did not (sync,
    webhooks) trust the map stored at connect time rather than paying for extra
    round trips on every delivery.
    """
    connection = _connection_of(integration)
    slug_map = attio_attributes.get_slug_map(connection)
    available = list(available_attributes or [])
    present = set(available)

    if available:
        if all(slug in present for slug in slug_map.values()):
            return slug_map, available
    elif attio_attributes.has_stored_slug_map(connection):
        return slug_map, available

    if not access_token:
        return slug_map, available

    try:
        result = attio_attributes.provision_for_connection(connection, access_token)
    except Exception:
        logger.exception("Attio attribute provisioning failed for connection %s", getattr(connection, "pk", None))
        return slug_map, available

    if result["errors"]:
        logger.warning("Attio attribute provisioning errors: %s", result["errors"])

    # Only the attributes Attio confirmed count as available. A create that
    # failed (usually a token without object_configuration:read-write) leaves
    # its key out of result["slug_map"], and writing to a slug that does not
    # exist makes Attio reject the whole record with a 400, losing every other
    # field on the push.
    resolved = result["slug_map"]
    slug_map.update(resolved)
    if available:
        for slug in resolved.values():
            if slug not in present:
                available.append(slug)
                present.add(slug)
        missing = [key for key in attio_attributes.CUSTOM_ATTRIBUTE_KEYS if key not in resolved]
        if missing:
            logger.warning(
                "Attio connection %s is missing attributes %s - they will be skipped on push "
                "until Attio is reconnected with read-write object configuration",
                getattr(connection, "pk", None),
                missing,
            )
    return slug_map, available


def upsert_attio_company(access_token: str, company_name: str, domain: str) -> str | None:
    """Create or update a company record in Attio by domain, returning its record_id."""
    url = f"{ATTIO_API_BASE}/objects/companies/records"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    payload = {
        "data": {
            "values": {
                "name": company_name,
                "domains": [domain]
            }
        }
    }
    try:
        resp = requests.put(
            url,
            json=payload,
            headers=headers,
            params={"matching_attribute": "domains"},
            timeout=15
        )
        if resp.status_code in (200, 201):
            data = resp.json().get("data") or {}
            return data.get("id", {}).get("record_id")
        else:
            logger.warning("Failed to upsert Attio company '%s': status %s, %s", company_name, resp.status_code, resp.text)
    except Exception as e:
        logger.warning("Error upserting Attio company '%s': %s", company_name, e)
    return None


def _fetch_attio_company_name(headers: dict, company_id: str) -> str:
    """
    Display name of an Attio company record, or '' when it cannot be read.

    A company created from a domain can have no name at all - Attio then shows
    its domain in the UI, so the domain is what we take too.
    """
    url = f"{ATTIO_API_BASE}/objects/companies/records/{company_id}"
    try:
        resp = requests.get(url, headers=headers, timeout=15)
        if resp.status_code != 200:
            logger.warning("Failed to fetch Attio company %s: status %s", company_id, resp.status_code)
            return ""
        values = (resp.json().get("data") or {}).get("values") or {}
        name_objs = values.get("name") or []
        name = (name_objs[0].get("value") or "").strip() if name_objs else ""
        if name:
            return name
        domain_objs = values.get("domains") or []
        return (domain_objs[0].get("domain") or "").strip() if domain_objs else ""
    except Exception as e:
        logger.warning("Error fetching Attio company %s: %s", company_id, e)
        return ""


def _read_attio_company(values: dict, headers: dict, company_cache: dict) -> str:
    """
    The person's company, from whichever attribute the push wrote it to:
    the `company_name` text attribute, else the standard `company` relationship
    to a Companies record (whose name is looked up once per record id).
    """
    company_objs = values.get("company_name") or []
    if company_objs:
        company = (company_objs[0].get("value") or "").strip()
        if company:
            return company

    for ref in values.get("company") or []:
        company_id = ref.get("target_record_id")
        if not company_id:
            continue
        if company_id not in company_cache:
            company_cache[company_id] = _fetch_attio_company_name(headers, company_id)
        if company_cache[company_id]:
            return company_cache[company_id]
    return ""


def _read_attio_website(values: dict) -> str:
    """The person's website from `website_url`, else `website` (the push writes either)."""
    for slug in ("website_url", "website"):
        website_objs = values.get(slug) or []
        if website_objs:
            website = (website_objs[0].get("original_url") or website_objs[0].get("value") or "").strip()
            if website:
                return website
    return ""


def _read_attio_linkedin(values: dict) -> str:
    """The person's LinkedIn URL from Attio's built-in `linkedin` attribute."""
    linkedin_objs = values.get("linkedin") or []
    if not linkedin_objs:
        return ""
    return (linkedin_objs[0].get("value") or "").strip()[:500]


def _find_lead_for_attio_record(workspace_id, record_id: str, email: str):
    """
    The lead an Attio person belongs to.

    One lead can be pushed to several CRMs (HubSpot, Attio, ...), and only the
    lead's own CRM holds matched_crm_id - every push also records its id in
    raw_payload.crm_links. Looking there too keeps a lead that was pushed to
    Attio after another CRM from coming back as a duplicate.
    """
    from apps.leads.models import Lead

    leads = Lead.objects.filter(workspace_id=workspace_id)
    existing = leads.filter(matched_crm_id=record_id).first()
    if not existing:
        existing = (
            leads.filter(raw_payload__crm_links__attio__id=record_id)
            .order_by("-updated_at")
            .first()
        )
    if not existing and email:
        from apps.integrations.services.crm_sync.upsert import find_lead_by_workspace_email

        existing = find_lead_by_workspace_email(workspace_id, email)
    return existing


def _link_lead_to_attio(lead, record_id: str) -> bool:
    """
    Record the Attio link on the lead (in memory). matched_crm_id/event_channel
    are only claimed when no other CRM owns them, so syncing from Attio never
    cuts a lead's HubSpot (or other) link. Returns True when anything changed.
    """
    changed = False
    raw = dict(lead.raw_payload or {})
    links = dict(raw.get("crm_links") or {})
    link = dict(links.get("attio") or {})
    if link.get("id") != record_id:
        link["id"] = record_id
        links["attio"] = link
        raw["crm_links"] = links
        lead.raw_payload = raw
        changed = True

    channel = (lead.event_channel or "").strip().lower()
    if channel in ("", "attio") and (channel != "attio" or lead.matched_crm_id != record_id):
        lead.event_channel = "attio"
        lead.matched_crm_id = record_id
        changed = True
    return changed


def sync_contacts_to_leads(workspace_id, event_id, user, limit_param=None):
    from apps.integrations.services.credential_resolver import resolve_attio_auth
    from apps.events.models import Event
    from apps.leads.models import Lead
    from apps.leads.services.person_merge import get_or_create_person_by_email

    result = {"created": 0, "updated": 0, "skipped": 0, "errors": []}

    integration = resolve_attio_auth(workspace_id)
    if integration is None:
        result["errors"].append("Attio is not connected for this workspace.")
        return result

    try:
        event = Event.objects.get(id=event_id, workspace_id=workspace_id)
    except Event.DoesNotExist:
        result["errors"].append("Event not found.")
        return result

    access_token, err = get_valid_access_token(integration)
    if err:
        result["errors"].append(f"Attio token error: {err}")
        return result

    slug_map, _ = resolve_custom_attribute_slugs(integration, access_token)

    url = f"{ATTIO_API_BASE}/objects/people/records/query"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    
    limit = 100
    offset = 0
    total_processed = 0
    company_cache = {}

    try:
        while True:
            current_limit = limit
            if limit_param is not None:
                current_limit = min(limit, int(limit_param) - total_processed)
                if current_limit <= 0:
                    break

            body = {
                "limit": current_limit,
                "offset": offset,
            }
            resp = requests.post(url, json=body, headers=headers, timeout=30)
            if resp.status_code != 200:
                result["errors"].append(resp.text or f"HTTP {resp.status_code}")
                break
            
            data = resp.json()
            records = data.get("data") or []
            if not records:
                break
                
            for record in records:
                record_id = record.get("id", {}).get("record_id")
                if not record_id:
                    continue

                values = record.get("values") or {}

                # --- email ---
                email_objs = values.get("email_addresses") or []
                email = ""
                for e_obj in email_objs:
                    if e_obj.get("email_address"):
                        email = e_obj["email_address"].strip()
                        break

                if not email:
                    result["skipped"] += 1
                    continue

                # --- name ---
                name_objs = values.get("name") or []
                first_name = "Unknown"
                last_name = ""
                full_name = ""
                for n_obj in name_objs:
                    first_name = n_obj.get("first_name") or first_name
                    last_name = n_obj.get("last_name") or last_name
                    full_name = n_obj.get("full_name") or full_name
                    break
                if not full_name:
                    full_name = f"{first_name} {last_name}".strip() or email

                # --- phone ---
                phone_objs = values.get("phone_numbers") or []
                phone = ""
                for p_obj in phone_objs:
                    if p_obj.get("phone_number"):
                        phone = p_obj["phone_number"].strip()
                        break

                # --- job title ---
                job_title_objs = values.get("job_title") or []
                job_title = ""
                if job_title_objs:
                    job_title = (job_title_objs[0].get("value") or "").strip()

                # --- company ---
                company = _read_attio_company(values, headers, company_cache)

                # --- location ---
                city_objs = values.get("city") or []
                city = (city_objs[0].get("value") or "").strip() if city_objs else ""

                state_objs = values.get("state") or []
                state = (state_objs[0].get("value") or "").strip() if state_objs else ""

                country_objs = values.get("country") or []
                country = (country_objs[0].get("value") or "").strip() if country_objs else ""

                # --- website ---
                website = _read_attio_website(values)

                # --- linkedin ---
                linkedin_url = _read_attio_linkedin(values)

                # --- our custom attributes ---
                custom = attio_attributes.extract_custom_values(values, slug_map)

                person, _ = get_or_create_person_by_email(
                    email,
                    defaults={
                        "full_name": full_name,
                        "current_company": company,
                        "current_title": job_title,
                    },
                )
                if full_name or company or job_title:
                    person.full_name = full_name or person.full_name
                    person.current_company = company or person.current_company
                    person.current_title = job_title or person.current_title
                    person.save(update_fields=["full_name", "current_company", "current_title", "updated_at"])

                existing = _find_lead_for_attio_record(workspace_id, record_id, email)

                if existing:
                    from apps.leads.services.lead_activity_log import (
                        log_contact_sync,
                        snapshot_lead_fields,
                    )

                    before = snapshot_lead_fields(existing)
                    channel_before = (existing.event_channel or "").strip()
                    crm_before = (existing.matched_crm_id or "").strip()
                    # Only a lead Attio brought in follows the sync's event; a
                    # lead captured in Pana and pushed out keeps its own event.
                    if existing.source == 'attio' or not existing.event_id:
                        existing.workspace_assignment_source = 'explicit'
                        existing.event = event
                        existing.event_name = event.name
                        existing.event_date = event.start_date
                    if user and not existing.captured_by_id:
                        existing.captured_by = user
                    existing.first_name = first_name or existing.first_name
                    existing.last_name = last_name or existing.last_name
                    existing.display_name = full_name or existing.display_name
                    existing.email = email or existing.email
                    existing.phone = phone or existing.phone
                    existing.company = company or existing.company
                    existing.job_title = job_title or existing.job_title
                    existing.city = city or existing.city
                    existing.state = state or existing.state
                    existing.country = country or existing.country
                    existing.website = website or existing.website
                    existing.linkedin_url = linkedin_url or existing.linkedin_url
                    _link_lead_to_attio(existing, record_id)
                    attio_attributes.apply_custom_values_to_lead(existing, custom)

                    raw_p = dict(existing.raw_payload or {})
                    raw_p.update({'attio_sync': True, 'attio_id': record_id, 'attio_custom': custom})
                    existing.raw_payload = raw_p
                    channel_after = (existing.event_channel or "").strip()
                    crm_after = (existing.matched_crm_id or "").strip()
                    newly_linked = (not channel_before and bool(channel_after)) or (
                        not crm_before and bool(crm_after)
                    )
                    existing.save()
                    log_contact_sync(
                        existing,
                        user=user,
                        source_label="Attio",
                        before=before,
                        force=newly_linked,
                    )
                    result["updated"] += 1
                else:
                    new_lead = Lead.objects.create(
                        workspace=event.workspace,
                        workspace_assignment_source='explicit',
                        event=event,
                        person=person,
                        event_name=event.name,
                        event_date=event.start_date,
                        event_channel='attio',
                        source='attio',
                        captured_by=user,
                        first_name=first_name,
                        last_name=last_name,
                        display_name=full_name,
                        email=email,
                        phone=phone,
                        company=company,
                        job_title=job_title,
                        city=city,
                        state=state,
                        country=country,
                        website=website,
                        linkedin_url=linkedin_url,
                        matched_crm_id=record_id,
                        raw_payload={'attio_sync': True, 'attio_id': record_id, 'attio_custom': custom},
                    )
                    changed = attio_attributes.apply_custom_values_to_lead(new_lead, custom)
                    if changed:
                        new_lead.save(update_fields=changed + ['updated_at'])
                    result["created"] += 1

                total_processed += 1
                if limit_param is not None and total_processed >= int(limit_param):
                    break

            if limit_param is not None and total_processed >= int(limit_param):
                break

            if len(records) < current_limit:
                break
            offset += limit
            
    except Exception as e:
        result["errors"].append(str(e))
        
    return result


def _delete_webhooks_at(headers: dict, webhook_url: str) -> None:
    """Delete this workspace's Attio webhooks that already target `webhook_url`."""
    try:
        resp = requests.get(f"{ATTIO_API_BASE}/webhooks", headers=headers, timeout=15)
        if resp.status_code != 200:
            return
        for webhook in (resp.json() or {}).get("data") or []:
            if webhook.get("target_url") != webhook_url:
                continue
            webhook_id = (webhook.get("id") or {}).get("webhook_id")
            if webhook_id:
                requests.delete(f"{ATTIO_API_BASE}/webhooks/{webhook_id}", headers=headers, timeout=15)
    except (requests.RequestException, ValueError) as exc:
        logger.warning("Could not clear old Attio webhooks: %s", exc)


def register_webhook(integration, webhook_url: str) -> tuple[bool, str | None]:
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "No access token"

    if webhook_url.startswith("http://"):
        webhook_url = webhook_url.replace("http://", "https://", 1)

    url = f"{ATTIO_API_BASE}/webhooks"

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }

    payload = {
        "data": {
            "target_url": webhook_url,
            "subscriptions": [
                {
                    "event_type": "record.created",
                    "filter": None,  # subscribe to all record.created events, unfiltered
                },
                {
                    "event_type": "record.updated",
                    "filter": None,  # subscribe to all record.updated events, unfiltered
                },
            ],
        }
    }

    # Each Attio webhook has its own signing secret and only the newest is
    # stored, so an older webhook at the same URL would double every event and
    # fail verification. Clear them first; re-registering is then safe.
    _delete_webhooks_at(headers, webhook_url)

    try:
        resp = requests.post(
            url,
            json=payload,
            headers=headers,
            timeout=15,
        )

        if resp.status_code not in (200, 201):
            return False, resp.text or f"HTTP {resp.status_code}"

        data = resp.json()

        webhook_data = data.get("data", {})

        secret = webhook_data.get("secret")

        if secret:
            integration.webhook_secret = secret
            integration.save(update_fields=["credentials"])

        return True, None

    except requests.RequestException as e:
        return False, str(e)

def handle_webhook_events(connection, events: list) -> dict:
    from apps.leads.models import Lead
    from apps.leads.services.person_merge import get_or_create_person_by_email

    updated = 0
    created = 0

    access_token, err = get_valid_access_token(connection)
    if err or not access_token:
        logger.error("Attio webhook processing failed: could not get access token: %s", err)
        return {"status": "error", "message": err or "No access token"}

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }

    slug_map, _ = resolve_custom_attribute_slugs(connection, access_token)
    company_cache = {}

    _webhook_processing.active = True
    try:
        for event in events:
            event_type = event.get("event_type")
            if event_type not in ("record.created", "record.updated"):
                continue

            evt_id = event.get("id") or {}
            object_id = evt_id.get("object_id")
            record_id = evt_id.get("record_id")
            if not record_id or object_id not in ("people", "person"):
                continue

            url = f"{ATTIO_API_BASE}/objects/people/records/{record_id}"
            try:
                resp = requests.get(url, headers=headers, timeout=15)
                if resp.status_code != 200:
                    logger.warning("Attio webhook failed to fetch record %s: %s", record_id, resp.text)
                    continue

                record = resp.json().get("data") or {}
                values = record.get("values") or {}

                # --- email ---
                email_objs = values.get("email_addresses") or []
                email = ""
                for e_obj in email_objs:
                    if e_obj.get("email_address"):
                        email = e_obj["email_address"].strip()
                        break

                if not email:
                    continue

                # --- name ---
                name_objs = values.get("name") or []
                first_name = "Unknown"
                last_name = ""
                full_name = ""
                for n_obj in name_objs:
                    first_name = n_obj.get("first_name") or first_name
                    last_name = n_obj.get("last_name") or last_name
                    full_name = n_obj.get("full_name") or full_name
                    break
                if not full_name:
                    full_name = f"{first_name} {last_name}".strip() or email

                # --- phone ---
                phone_objs = values.get("phone_numbers") or []
                phone = ""
                for p_obj in phone_objs:
                    if p_obj.get("phone_number"):
                        phone = p_obj["phone_number"].strip()
                        break

                # --- job title ---
                job_title_objs = values.get("job_title") or []
                job_title = (job_title_objs[0].get("value") or "").strip() if job_title_objs else ""

                # --- company ---
                company = _read_attio_company(values, headers, company_cache)

                # --- location ---
                city_objs = values.get("city") or []
                city = (city_objs[0].get("value") or "").strip() if city_objs else ""

                state_objs = values.get("state") or []
                state = (state_objs[0].get("value") or "").strip() if state_objs else ""

                country_objs = values.get("country") or []
                country = (country_objs[0].get("value") or "").strip() if country_objs else ""

                # --- website ---
                website = _read_attio_website(values)

                # --- linkedin ---
                linkedin_url = _read_attio_linkedin(values)

                # --- our custom attributes ---
                custom = attio_attributes.extract_custom_values(values, slug_map)

                person, _ = get_or_create_person_by_email(
                    email,
                    defaults={
                        "full_name": full_name,
                        "current_company": company,
                        "current_title": job_title,
                    },
                )

                existing = _find_lead_for_attio_record(connection.workspace_id, record_id, email)

                if existing:
                    from apps.leads.services.lead_activity_log import (
                        log_contact_sync,
                        snapshot_lead_fields,
                    )

                    before = snapshot_lead_fields(existing)
                    changed = _link_lead_to_attio(existing, record_id)
                    for attr, new_val in [
                        ("first_name", first_name),
                        ("last_name", last_name),
                        ("display_name", full_name),
                        ("email", email),
                    ]:
                        if new_val and getattr(existing, attr) != new_val:
                            setattr(existing, attr, new_val)
                            changed = True

                    for attr, new_val in [
                        ("phone", phone),
                        ("company", company),
                        ("job_title", job_title),
                        ("city", city),
                        ("state", state),
                        ("country", country),
                        ("website", website),
                        ("linkedin_url", linkedin_url),
                    ]:
                        if new_val and getattr(existing, attr) != new_val:
                            setattr(existing, attr, new_val)
                            changed = True

                    if attio_attributes.apply_custom_values_to_lead(existing, custom):
                        changed = True

                    raw_p = dict(existing.raw_payload or {})
                    raw_p.update({'attio_sync': True, 'attio_id': record_id, 'attio_custom': custom})
                    existing.raw_payload = raw_p

                    if changed:
                        existing.save()
                        log_contact_sync(
                            existing,
                            user=None,
                            source_label="Attio",
                            before=before,
                            force=True,
                        )
                        updated += 1
                        logger.info("Attio webhook updated lead %s ← record %s", existing.id, record_id)
                else:
                    from apps.events.models import Event
                    event_id = (connection.config or {}).get("default_sync_event_id")
                    event_obj = None
                    if event_id:
                        event_obj = Event.objects.filter(id=event_id, workspace=connection.workspace).first()
                    if not event_obj:
                        event_obj = Event.objects.filter(workspace=connection.workspace).first()

                    if event_obj:
                        new_lead = Lead.objects.create(
                            workspace=connection.workspace,
                            workspace_assignment_source='explicit',
                            event=event_obj,
                            person=person,
                            event_name=event_obj.name,
                            event_date=event_obj.start_date,
                            event_channel='attio',
                            source='attio',
                            captured_by=connection.created_by,
                            first_name=first_name,
                            last_name=last_name,
                            display_name=full_name,
                            email=email,
                            phone=phone,
                            company=company,
                            job_title=job_title,
                            city=city,
                            state=state,
                            country=country,
                            website=website,
                            linkedin_url=linkedin_url,
                            matched_crm_id=record_id,
                            raw_payload={'attio_sync': True, 'attio_id': record_id, 'attio_custom': custom},
                        )
                        lead_changed = attio_attributes.apply_custom_values_to_lead(new_lead, custom)
                        if lead_changed:
                            new_lead.save(update_fields=lead_changed + ['updated_at'])
                        created += 1
                        logger.info("Attio webhook created lead ← record %s", record_id)

            except Exception:
                logger.exception("Failed to process Attio webhook event for record %s", record_id)
                continue
    finally:
        _webhook_processing.active = False

    return {"status": "ok", "created": created, "updated": updated}


def get_contact_stats(integration) -> tuple[dict | None, str | None]:
    """Get total Attio contact count and estimation of those with emails."""
    access_token, err = get_valid_access_token(integration)
    if err:
        return None, err

    url = f"{ATTIO_API_BASE}/objects/people/records/query"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    
    total_contacts = 0
    has_email_contacts = 0
    
    try:
        offset = 0
        limit = 100
        while offset < 500:
            resp = requests.post(url, json={"limit": limit, "offset": offset}, headers=headers, timeout=15)
            if resp.status_code != 200:
                return None, resp.text or f"HTTP {resp.status_code}"
                
            data = resp.json()
            records = data.get("data") or []
            if not records:
                break
                
            total_contacts += len(records)
            for record in records:
                values = record.get("values") or {}
                email_objs = values.get("email_addresses") or []
                email = ""
                for e_obj in email_objs:
                    if e_obj.get("email_address"):
                        email = e_obj["email_address"].strip()
                        break
                if email:
                    has_email_contacts += 1
                    
            if len(records) < limit:
                break
            offset += limit
            
        return {
            "total_contacts": total_contacts,
            "has_email_contacts": has_email_contacts
        }, None
    except Exception as e:
        return None, str(e)


def _attio_phone_value(lead) -> list[dict] | None:
    """
    The lead's phone in E.164, or None when it cannot be put in that form.

    Attio validates phone numbers and rejects the *entire* record with a 400
    when one arrives without a country code, so a number we cannot normalize is
    left out rather than costing the push every other field.

    The normalizer is shared with the other channels that send numbers, so all
    of them agree on what a stored number means: a bare national number takes
    the workspace default country code, and a number that already carries one
    is never second-guessed.
    """
    from common.phone import to_e164

    raw = (getattr(lead, "phone", None) or "").strip()
    if not raw:
        return None

    e164 = to_e164(raw)
    if not e164:
        logger.info(
            "Attio push: skipping unusable phone %r on lead %s",
            raw,
            getattr(lead, "id", None),
        )
        return None
    return [{"original_phone_number": e164}]


def _lead_to_attio_properties(lead, available_attributes=None, company_id=None, slug_map=None) -> dict:
    """Map local lead fields to Attio People record values."""
    fetched_attributes = available_attributes
    if not available_attributes:
        # Fallback to standard/core system fields if attributes query failed
        available_attributes = [
            "name",
            "email_addresses",
            "phone_numbers",
            "job_title",
            "company",  # standard relationship field
        ]

    values = {}

    # Name
    first = (lead.first_name or "").strip()
    last = (lead.last_name or "").strip()
    full = (lead.display_name or "").strip()
    if not full and (first or last):
        full = f"{first} {last}".strip()

    # Attio requires all three name parts on every write and rejects the whole
    # record with a 400 when one is missing, so an empty part is sent as "".
    if first or last or full:
        values["name"] = [{"first_name": first, "last_name": last, "full_name": full}]

    # Email
    email = (lead.email or "").strip()
    if email:
        values["email_addresses"] = [{"email_address": email}]

    # Phone
    if "phone_numbers" in available_attributes:
        phone_value = _attio_phone_value(lead)
        if phone_value:
            values["phone_numbers"] = phone_value

    # Job title
    if "job_title" in available_attributes:
        job_title = (getattr(lead, "job_title", None) or "").strip()
        if job_title:
            values["job_title"] = [{"value": job_title}]

    # Company mapping
    company = (getattr(lead, "company", None) or "").strip()
    if company:
        if "company_name" in available_attributes:
            values["company_name"] = [{"value": company}]
        elif "company" in available_attributes and company_id:
            values["company"] = [
                {
                    "target_object": "companies",
                    "target_record_id": company_id
                }
            ]

    # Location
    if "city" in available_attributes:
        city = (getattr(lead, "city", None) or "").strip()
        if city:
            values["city"] = [{"value": city}]

    if "state" in available_attributes:
        state = (getattr(lead, "state", None) or "").strip()
        if state:
            values["state"] = [{"value": state}]

    if "country" in available_attributes:
        country = (getattr(lead, "country", None) or "").strip()
        if country:
            values["country"] = [{"value": country}]

    # Website
    website = (getattr(lead, "website", None) or "").strip()
    if website:
        if "website_url" in available_attributes:
            values["website_url"] = [{"original_url": website}]
        elif "website" in available_attributes:
            values["website"] = [{"original_url": website}]

    # LinkedIn - Attio's built-in People attribute, so nothing is provisioned.
    if "linkedin" in available_attributes:
        linkedin_url = (getattr(lead, "linkedin_url", None) or "").strip()
        if linkedin_url:
            values["linkedin"] = [{"value": linkedin_url}]

    # Our provisioned custom attributes, with the lead's live values:
    # Lead Source / Event Name / Event Lead Interest Level / Event Lead Tags /
    # Event Notes / Next Follow-up Date / Pana Lead URL.
    if slug_map:
        values.update(
            attio_attributes.custom_values_for_lead(
                lead,
                slug_map,
                available_slugs=set(fetched_attributes) if fetched_attributes else None,
            )
        )

    return values


def push_lead_to_attio(
    integration,
    lead,
    available_attributes=None,
    company_cache=None,
    slug_map=None,
) -> tuple[bool, str | None]:
    """Create or update a contact in Attio for a local lead."""
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    if available_attributes is None:
        available_attributes = get_people_attributes(access_token)

    if slug_map is None:
        slug_map, available_attributes = resolve_custom_attribute_slugs(
            integration, access_token, available_attributes
        )

    if company_cache is None:
        company_cache = {}

    company_id = None
    company = (getattr(lead, "company", None) or "").strip()
    if company and "company" in available_attributes and "company_name" not in available_attributes:
        # Determine email/website domains
        email = (lead.email or "").strip()
        domain = None
        from common.email_domain import is_business_email, extract_domain
        if email and is_business_email(email):
            domain = extract_domain(email)
        if not domain and getattr(lead, "website", None):
            web_str = lead.website.strip()
            if web_str:
                if not (web_str.startswith("http://") or web_str.startswith("https://")):
                    web_str = "https://" + web_str
                try:
                    parsed = urlparse(web_str)
                    netloc = parsed.netloc or parsed.path
                    if ":" in netloc:
                        netloc = netloc.split(":")[0]
                    if netloc.startswith("www."):
                        netloc = netloc[4:]
                    dom = netloc.strip().lower()
                    if dom and "." in dom:
                        from common.email_domain import is_consumer_or_disposable_domain
                        if not is_consumer_or_disposable_domain(dom):
                            domain = dom
                except Exception:
                    pass
        if domain:
            if domain in company_cache:
                company_id = company_cache[domain]
            else:
                company_id = upsert_attio_company(access_token, company, domain)
                if company_id:
                    company_cache[domain] = company_id

    crm_id = get_crm_id_for_provider(lead, "attio")
    props = _lead_to_attio_properties(
        lead, available_attributes, company_id=company_id, slug_map=slug_map
    )

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }

    if crm_id:
        if not props:
            return False, "Nothing to push"
        url = f"{ATTIO_API_BASE}/objects/people/records/{crm_id}"
        payload = {"data": {"values": props}}
        try:
            # PUT, not PATCH: on a multi-value attribute Attio's PATCH *appends*
            # and its PUT overwrites. Appending means a lead whose email changed
            # ends up with both addresses on the Attio person, and a tag removed
            # in Pana can never be removed in Attio. Attributes we do not send
            # are untouched either way.
            resp = requests.put(url, json=payload, headers=headers, timeout=15)
            if resp.status_code in (200, 201):
                from apps.leads.services.crm_push_tracking import record_crm_link
                record_crm_link(lead, "attio", crm_id)
                return True, None
            if resp.status_code != 404:
                return False, f"HTTP {resp.status_code}: {resp.text[:300]}"
        except Exception as e:
            return False, str(e)
        # 404: the stored record was deleted in Attio, or belongs to an Attio
        # workspace that is no longer the connected one. Fall through to the
        # email upsert below, which re-links the lead to the live record.
        logger.info(
            "Attio record %s for lead %s no longer exists - re-creating by email",
            crm_id,
            getattr(lead, "id", None),
        )

    email = (lead.email or "").strip()
    if not email:
        return False, "Email is required to create an Attio contact"

    url = f"{ATTIO_API_BASE}/objects/people/records"
    payload = {"data": {"values": props}}
    try:
        resp = requests.put(
            url,
            json=payload,
            headers=headers,
            params={"matching_attribute": "email_addresses"},
            timeout=15,
        )
        if resp.status_code in (200, 201):
            data = resp.json().get("data") or {}
            new_id = data.get("id", {}).get("record_id")
            if new_id:
                from apps.leads.services.crm_push_tracking import record_crm_link
                record_crm_link(lead, "attio", new_id)
                return True, None
        return False, f"HTTP {resp.status_code}: {resp.text[:300]}"
    except Exception as e:
        return False, str(e)


def push_leads_to_attio(workspace_id, lead_ids, user=None) -> dict:
    """Push one or more workspace leads to Attio CRM."""
    from apps.integrations.services.credential_resolver import resolve_attio_auth
    from apps.leads.models import Lead
    from apps.leads.services.crm_push_tracking import (
        get_crm_id_for_provider,
        log_crm_push_activity,
        record_crm_link,
    )

    integration = resolve_attio_auth(workspace_id)
    if integration is None:
        return {
            "error": "Attio is not connected for this workspace.",
            "pushed": 0,
            "failed": 0,
            "skipped": 0,
            "results": [],
        }

    if not isinstance(lead_ids, list) or not lead_ids:
        return {
            "error": "lead_ids must be a non-empty list.",
            "pushed": 0,
            "failed": 0,
            "skipped": 0,
            "results": [],
        }

    leads = list(
        Lead.objects.filter(workspace_id=workspace_id, id__in=lead_ids).order_by("created_at")
    )
    if not leads:
        return {
            "error": "No matching leads found.",
            "pushed": 0,
            "failed": 0,
            "skipped": 0,
            "results": [],
        }

    access_token, err = get_valid_access_token(integration)
    available_attributes = []
    slug_map = None
    if not err and access_token:
        available_attributes = get_people_attributes(access_token)
        slug_map, available_attributes = resolve_custom_attribute_slugs(
            integration, access_token, available_attributes
        )

    company_cache = {}
    results = []
    pushed = failed = skipped = 0
    for lead in leads:
        ok, err = push_lead_to_attio(
            integration,
            lead,
            available_attributes=available_attributes,
            company_cache=company_cache,
            slug_map=slug_map,
        )
        if ok:
            pushed += 1
            try:
                crm_id = get_crm_id_for_provider(lead, "attio")
                if crm_id:
                    record_crm_link(lead, "attio", crm_id)
                log_crm_push_activity(
                    lead,
                    "attio",
                    user=user,
                    crm_id=crm_id,
                )
            except Exception as exc:
                logger.warning("Failed to log Attio push activity for lead %s: %s", lead.id, exc)
        else:
            failed += 1
        results.append(
            {
                "lead_id": str(lead.id),
                "ok": ok,
                "skipped": False,
                "error": err or "",
                "matched_crm_id": (lead.matched_crm_id or "").strip(),
            }
        )

    message_parts = []
    if pushed:
        message_parts.append(f"Pushed {pushed} lead(s) to Attio")
    if failed:
        message_parts.append(f"{failed} failed")
    if skipped:
        message_parts.append(f"{skipped} skipped")
    message = ". ".join(message_parts) + "." if message_parts else "No leads processed."

    return {
        "message": message,
        "pushed": pushed,
        "failed": failed,
        "skipped": skipped,
        "results": results,
    }



