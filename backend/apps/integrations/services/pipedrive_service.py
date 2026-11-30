"""
Pipedrive CRM OAuth 2.0 service.
- Build auth URL, exchange code for tokens, refresh tokens.
- Fetch Persons and Deals, sync to Lead/Person with source='crm', event_channel='pipedrive'.
- Two-way sync: push lead changes back to Pipedrive + webhook receiver.
"""
from __future__ import annotations

import hmac
import logging
import secrets
import threading
from datetime import datetime, timedelta, timezone as dt_timezone
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)

PIPEDRIVE_AUTH_BASE = "https://oauth.pipedrive.com/oauth/authorize"
PIPEDRIVE_TOKEN_URL = "https://oauth.pipedrive.com/oauth/token"
PIPEDRIVE_API_BASE = "https://api.pipedrive.com/v1"

PIPEDRIVE_SCOPES = (
    "base contacts:read contacts:write deals:read webhooks:read webhooks:write"
)

_sync_processing = threading.local()
_webhook_processing = threading.local()

PERSONS_PAGE_LIMIT = 100
DEALS_PAGE_LIMIT = 100


def get_client_id() -> str:
    return getattr(settings, "PIPEDRIVE_CLIENT_ID", "") or ""


def get_client_secret() -> str:
    return getattr(settings, "PIPEDRIVE_CLIENT_SECRET", "") or ""


def get_redirect_uri() -> str:
    return getattr(settings, "PIPEDRIVE_REDIRECT_URI", "") or ""


def generate_auth_url(redirect_uri: str, state: str) -> str | None:
    client_id = get_client_id()
    if not client_id:
        return None
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "state": state,
    }
    return f"{PIPEDRIVE_AUTH_BASE}?{urlencode(params)}"


def exchange_code_for_tokens(
    code: str,
    redirect_uri: str,
) -> tuple[dict | None, str | None]:
    """
    Exchange authorization code for tokens.
    Returns (token_data, error_message).
    token_data contains: access_token, refresh_token, expires_in, api_domain.
    """
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Pipedrive credentials not configured"

    try:
        resp = requests.post(
            PIPEDRIVE_TOKEN_URL,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
            },
            auth=(client_id, client_secret),
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        return resp.json(), None
    except requests.RequestException as exc:
        return None, str(exc)


def refresh_tokens(integration) -> tuple[str | None, str | None]:
    """
    Refresh the access token. Updates integration in DB.
    Returns (new_access_token, error_message).
    """
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Pipedrive credentials not configured"
    if not integration.refresh_token:
        return None, "No refresh token stored"

    try:
        resp = requests.post(
            PIPEDRIVE_TOKEN_URL,
            data={
                "grant_type": "refresh_token",
                "refresh_token": integration.refresh_token,
            },
            auth=(client_id, client_secret),
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
    except requests.RequestException as exc:
        return None, str(exc)

    access_token = data.get("access_token", "")
    refresh_token = data.get("refresh_token", integration.refresh_token)
    expires_in = int(data.get("expires_in") or 3600)

    integration.access_token_encrypted = access_token
    integration.refresh_token_encrypted = refresh_token
    integration.expires_at = timezone.now() + timedelta(seconds=expires_in - 60)
    integration.save(update_fields=["access_token_encrypted", "refresh_token_encrypted", "expires_at", "updated_at"])
    return access_token, None


def get_valid_access_token(integration) -> tuple[str | None, str | None]:
    """Return a valid access token, refreshing if needed."""
    if integration.expires_at and timezone.now() < integration.expires_at - timedelta(minutes=5):
        return integration.access_token, None
    return refresh_tokens(integration)


def _api_headers(access_token: str) -> dict:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }


def _api_base(integration) -> str:
    """Use the api_domain returned during OAuth if available, else default."""
    domain = (integration.raw_payload or {}).get("api_domain") or "api.pipedrive.com"
    # Pipedrive sometimes returns the full URL (e.g. "https://company.pipedrive.com")
    # Strip the protocol so we don't double-prefix it.
    domain = domain.removeprefix("https://").removeprefix("http://").rstrip("/")
    return f"https://{domain}/v1"


def fetch_persons_page(
    integration,
    access_token: str,
    start: int = 0,
    limit: int = PERSONS_PAGE_LIMIT,
) -> tuple[list, bool]:
    """
    Fetch one page of Persons from Pipedrive.
    Returns (persons_list, has_more).
    """
    base = _api_base(integration)
    try:
        resp = requests.get(
            f"{base}/persons",
            headers=_api_headers(access_token),
            params={"start": start, "limit": limit},
            timeout=20,
        )
        if resp.status_code != 200:
            logger.warning("Pipedrive persons fetch error: %s %s", resp.status_code, resp.text[:300])
            return [], False
        body = resp.json()
        data = body.get("data") or []
        pagination = (body.get("additional_data") or {}).get("pagination") or {}
        has_more = bool(pagination.get("more_items_in_collection"))
        return data, has_more
    except requests.RequestException as exc:
        logger.exception("Pipedrive persons request failed: %s", exc)
        return [], False


def fetch_deals_for_person(
    integration,
    access_token: str,
    person_id: int,
) -> list:
    """Fetch open/won deals associated with a person."""
    base = _api_base(integration)
    try:
        resp = requests.get(
            f"{base}/persons/{person_id}/deals",
            headers=_api_headers(access_token),
            params={"status": "all_not_deleted", "limit": 5},
            timeout=15,
        )
        if resp.status_code != 200:
            return []
        return resp.json().get("data") or []
    except requests.RequestException:
        return []


def _person_email(person_data: dict) -> str:
    emails = person_data.get("email") or []
    for e in emails:
        if isinstance(e, dict) and e.get("value"):
            return e["value"]
    return ""


def _person_phone(person_data: dict) -> str:
    phones = person_data.get("phone") or []
    for p in phones:
        if isinstance(p, dict) and p.get("value"):
            return p["value"]
    return ""


def _person_company(person_data: dict) -> str:
    """Return org name from Pipedrive person payload, never None."""
    org = person_data.get("org_id") or {}
    if isinstance(org, dict):
        return str(org.get("name") or "").strip()
    return ""


def sync_persons(workspace, event, user) -> dict:
    """
    Fetch all Pipedrive Persons and upsert into Lead/Person with
    source='pipedrive', event_channel='pipedrive'.
    Returns summary dict.
    """
    from apps.integrations.services.credential_resolver import resolve_pipedrive_auth
    from apps.leads.models import Lead, Person
    from apps.leads.services.person_identity import resolve_person_by_linkedin_url
    from apps.leads.services.person_merge import get_or_create_person_by_email

    integration = resolve_pipedrive_auth(workspace.id)
    if integration is None:
        return {"error": "Pipedrive not connected for this workspace"}

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return {"error": err or "Could not get access token"}

    created_count = 0
    updated_count = 0
    start = 0

    _sync_processing.active = True
    try:
        while True:
            persons, has_more = fetch_persons_page(integration, access_token, start=start)
            if not persons:
                break

            for person in persons:
                email = _person_email(person)
                phone = _person_phone(person)
                name = (person.get("name") or "").strip()
                company = _person_company(person)
                crm_id = str(person.get("id") or "")
                im_entries = person.get("im") or []
                linkedin_url = ""
                if isinstance(im_entries, list):
                    for im in im_entries:
                        if isinstance(im, dict) and (im.get("label") or "").lower() == "linkedin" and im.get("value"):
                            linkedin_url = im["value"]
                            break
                elif isinstance(im_entries, dict):
                    linkedin_url = im_entries.get("linkedin") or ""

                if not name and not email:
                    continue

                # Try to find existing lead by email or crm_id
                lead = None
                if email:
                    lead = Lead.objects.filter(workspace=workspace, email=email).first()
                if not lead and crm_id:
                    lead = Lead.objects.filter(
                        workspace=workspace, matched_crm_id=crm_id
                    ).first()

                if lead:
                    from apps.leads.services.lead_activity_log import (
                        log_contact_sync,
                        snapshot_lead_fields,
                    )

                    before = snapshot_lead_fields(lead)
                    changed = False
                    if email and not lead.email:
                        lead.email = email
                        changed = True
                    if phone and not lead.phone:
                        lead.phone = phone
                        changed = True
                    if company and not lead.company:
                        lead.company = company
                        changed = True
                    if crm_id and not lead.matched_crm_id:
                        lead.matched_crm_id = crm_id
                        lead.event_channel = lead.event_channel or "pipedrive"
                        changed = True
                    if changed:
                        lead.save()
                        log_contact_sync(
                            lead,
                            user=user,
                            source_label="Pipedrive",
                            before=before,
                            force=True,
                        )
                    updated_count += 1
                else:
                    name_parts = name.split(" ", 1)
                    first = name_parts[0]
                    last = name_parts[1] if len(name_parts) > 1 else ""

                    person_obj = None
                    if linkedin_url:
                        person_obj = resolve_person_by_linkedin_url(linkedin_url, workspace=workspace)
                    if not person_obj and email:
                        person_obj = Person.objects.filter(primary_email=email).first()

                    if not person_obj:
                        person_obj, _ = get_or_create_person_by_email(
                            email or f"pipedrive-{crm_id}@noemail.local",
                            defaults={
                                "full_name": name or first,
                                "current_company": company or "",
                                "current_title": "",
                            },
                        )
                        if linkedin_url and not person_obj.linkedin_url:
                            person_obj.linkedin_url = linkedin_url
                            person_obj.save(update_fields=["linkedin_url", "updated_at"])
                    else:
                        changed_person = False
                        if name and not person_obj.full_name:
                            person_obj.full_name = name
                            changed_person = True
                        if company and not person_obj.current_company:
                            person_obj.current_company = company
                            changed_person = True
                        if linkedin_url and not person_obj.linkedin_url:
                            person_obj.linkedin_url = linkedin_url
                            changed_person = True
                        if changed_person:
                            person_obj.save(update_fields=["full_name", "current_company", "linkedin_url", "updated_at"])

                    Lead.objects.create(
                        workspace=workspace,
                        event=event,
                        first_name=first,
                        last_name=last,
                        display_name=name,
                        email=email,
                        phone=phone,
                        company=company,
                        linkedin_url=linkedin_url,
                        source="pipedrive",
                        event_channel="pipedrive",
                        matched_crm_id=crm_id,
                        captured_by=user,
                        person=person_obj,
                    )
                    created_count += 1

            if not has_more:
                break
            start += PERSONS_PAGE_LIMIT
    finally:
        _sync_processing.active = False

    return {
        "created": created_count,
        "updated": updated_count,
        "total": created_count + updated_count,
    }


# ---------------------------------------------------------------------------
# Two-way sync: App → Pipedrive
# ---------------------------------------------------------------------------

def is_syncing_contacts() -> bool:
    from apps.integrations.services.crm_sync.sync_guard import is_syncing_contacts as _crm_guard_active

    return bool(getattr(_sync_processing, "active", False)) or _crm_guard_active()


def is_processing_webhook() -> bool:
    return bool(getattr(_webhook_processing, "active", False))


def _lead_to_pipedrive_payload(integration, access_token: str, lead) -> dict:
    payload: dict = {}
    name = (lead.display_name or f"{lead.first_name or ''} {lead.last_name or ''}").strip()
    if name:
        payload["name"] = name
    if lead.email:
        payload["email"] = [{"value": lead.email, "primary": True, "label": "work"}]
    if lead.phone:
        payload["phone"] = [{"value": lead.phone, "primary": True, "label": "work"}]
    company = (lead.company or "").strip()
    if company:
        org_id, org_err = _find_or_create_org_id(integration, access_token, company)
        if org_err:
            logger.warning("Pipedrive org lookup failed for lead %s: %s", lead.id, org_err)
        elif org_id:
            payload["org_id"] = org_id
    return payload


def search_pipedrive_person_id_by_email(
    integration,
    access_token: str,
    email: str,
) -> tuple[str | None, str | None]:
    normalized = (email or "").strip()
    if not normalized:
        return None, None
    base = _api_base(integration)
    try:
        resp = requests.get(
            f"{base}/persons/search",
            headers=_api_headers(access_token),
            params={"term": normalized, "fields": "email", "exact_match": True},
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        items = ((resp.json() or {}).get("data") or {}).get("items") or []
        for row in items:
            person = row.get("item") if isinstance(row, dict) else None
            if not isinstance(person, dict):
                continue
            person_id = str(person.get("id") or "").strip()
            if person_id:
                return person_id, None
        return None, None
    except requests.RequestException as exc:
        return None, str(exc)


def _find_or_create_org_id(
    integration,
    access_token: str,
    company_name: str,
) -> tuple[int | None, str | None]:
    normalized = (company_name or "").strip()
    if not normalized:
        return None, None
    base = _api_base(integration)
    headers = _api_headers(access_token)
    try:
        resp = requests.get(
            f"{base}/organizations/search",
            headers=headers,
            params={"term": normalized, "exact_match": True},
            timeout=15,
        )
        if resp.status_code == 200:
            items = ((resp.json() or {}).get("data") or {}).get("items") or []
            for row in items:
                org = row.get("item") if isinstance(row, dict) else None
                if isinstance(org, dict) and org.get("id"):
                    return int(org["id"]), None
        create_resp = requests.post(
            f"{base}/organizations",
            headers=headers,
            json={"name": normalized},
            timeout=15,
        )
        if create_resp.status_code not in (200, 201):
            return None, create_resp.text or f"HTTP {create_resp.status_code}"
        org_id = ((create_resp.json() or {}).get("data") or {}).get("id")
        if org_id:
            return int(org_id), None
        return None, "Pipedrive create organization response missing id"
    except requests.RequestException as exc:
        return None, str(exc)


def _update_pipedrive_person(
    integration,
    access_token: str,
    lead,
    crm_id: str,
    payload: dict,
    custom: dict | None = None,
) -> tuple[bool, str | None]:
    if not payload and not custom:
        return False, "Nothing to push"
    base = _api_base(integration)
    try:
        resp = requests.put(
            f"{base}/persons/{crm_id}",
            headers=_api_headers(access_token),
            json={**payload, **(custom or {})},
            timeout=15,
        )
        if resp.status_code == 400 and custom and payload:
            # A custom field deleted or changed in Pipedrive since provisioning
            # must not cost the standard fields; they go through on their own.
            logger.warning(
                "Pipedrive rejected custom fields for lead %s, retrying without them: %s",
                lead.id,
                resp.text[:300],
            )
            resp = requests.put(
                f"{base}/persons/{crm_id}",
                headers=_api_headers(access_token),
                json=payload,
                timeout=15,
            )
        if resp.status_code == 200:
            logger.info("Pipedrive push OK for lead %s → person %s", lead.id, crm_id)
            return True, None
        logger.warning("Pipedrive push failed for lead %s: HTTP %s", lead.id, resp.status_code)
        return False, f"HTTP {resp.status_code}: {resp.text[:300]}"
    except requests.RequestException as exc:
        logger.exception("Pipedrive push failed for lead %s: %s", lead.id, exc)
        return False, str(exc)


def _create_pipedrive_person(
    integration,
    access_token: str,
    payload: dict,
    custom: dict | None = None,
) -> tuple[str | None, str | None]:
    base = _api_base(integration)
    try:
        resp = requests.post(
            f"{base}/persons",
            headers=_api_headers(access_token),
            json={**payload, **(custom or {})},
            timeout=15,
        )
        if resp.status_code == 400 and custom:
            logger.warning("Pipedrive rejected custom fields on create, retrying without them: %s", resp.text[:300])
            resp = requests.post(
                f"{base}/persons",
                headers=_api_headers(access_token),
                json=payload,
                timeout=15,
            )
        if resp.status_code not in (200, 201):
            return None, f"HTTP {resp.status_code}: {resp.text[:300]}"
        person_id = str(((resp.json() or {}).get("data") or {}).get("id") or "").strip()
        if not person_id:
            return None, "Pipedrive create response missing person id"
        return person_id, None
    except requests.RequestException as exc:
        return None, str(exc)


def _link_lead_to_pipedrive_person(lead, person_id: str) -> None:
    from apps.leads.services.crm_push_tracking import record_crm_link

    record_crm_link(lead, "pipedrive", person_id)


def push_lead_to_pipedrive(integration, lead) -> tuple[bool, str | None]:
    """
    Create or update a Pipedrive person for a local lead.

    - With matched_crm_id: PUT existing person
    - Without ID: search by email, link + update, or POST a new person
    """
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    payload = _lead_to_pipedrive_payload(integration, access_token, lead)
    # The event fields (crm_fields), provisioned on demand for a connection
    # made before field provisioning existed.
    from apps.integrations.services import pipedrive_fields

    custom = pipedrive_fields.custom_fields_for_lead(
        lead, pipedrive_fields.resolve_field_map(integration, access_token)
    )
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider

    crm_id = get_crm_id_for_provider(lead, "pipedrive")

    if crm_id:
        return _update_pipedrive_person(integration, access_token, lead, crm_id, payload, custom)

    email = (lead.email or "").strip()
    if not email:
        return False, "Email is required to create a Pipedrive person"

    existing_id, search_err = search_pipedrive_person_id_by_email(integration, access_token, email)
    if search_err:
        return False, search_err

    if existing_id:
        _link_lead_to_pipedrive_person(lead, existing_id)
        if not payload and not custom:
            return True, None
        return _update_pipedrive_person(integration, access_token, lead, existing_id, payload, custom)

    create_payload = payload or {"name": (lead.display_name or email).strip(), "email": [{"value": email, "primary": True}]}
    if "name" not in create_payload:
        create_payload["name"] = (lead.display_name or email).strip()
    if "email" not in create_payload:
        create_payload["email"] = [{"value": email, "primary": True}]

    new_id, create_err = _create_pipedrive_person(integration, access_token, create_payload, custom)
    if create_err or not new_id:
        return False, create_err or "Failed to create Pipedrive person"

    _link_lead_to_pipedrive_person(lead, new_id)
    logger.info("Pipedrive create OK for lead %s → person %s", lead.id, new_id)
    return True, None


def push_leads_to_pipedrive(workspace_id, lead_ids, user=None) -> dict:
    """
    Push one or more workspace leads to Pipedrive (create, link, or update persons).
    """
    from apps.integrations.services.credential_resolver import resolve_pipedrive_auth
    from apps.leads.services.crm_push import bulk_push_leads

    return bulk_push_leads(
        workspace_id,
        lead_ids,
        provider="pipedrive",
        resolve_auth=resolve_pipedrive_auth,
        push_one=push_lead_to_pipedrive,
        user=user,
    )


# ---------------------------------------------------------------------------
# Two-way sync: Pipedrive → App (webhook handler)
# ---------------------------------------------------------------------------


def handle_person_webhook(workspace, event_data: dict) -> dict:
    """
    Process a Pipedrive person.* webhook event.
    Finds the local leads linked to the person (its own lead, or leads pushed
    to it) and updates them in-place, event fields included.
    """
    from apps.integrations.services import crm_fields, pipedrive_fields
    from apps.integrations.services.credential_resolver import resolve_pipedrive_auth

    action = event_data.get("meta", {}).get("action", "")
    person = event_data.get("current") or event_data.get("data") or {}
    crm_id = str(person.get("id") or "")
    if not crm_id:
        return {"status": "skipped", "reason": "no_person_id"}

    leads = crm_fields.leads_for_crm_record(workspace.id, "pipedrive", crm_id)
    if not leads.exists():
        return {"status": "skipped", "reason": "no_matching_lead"}

    if action == "deleted":
        return {"status": "skipped", "reason": "delete_not_synced"}

    email = _person_email(person)
    phone = _person_phone(person)
    name = (person.get("name") or "").strip()
    company = _person_company(person)

    integration = resolve_pipedrive_auth(workspace.id)
    field_map = crm_fields.stored_field_map(integration, pipedrive_fields.CONFIG_KEY) if integration else {}
    custom = pipedrive_fields.extract_custom_values(person, field_map)

    logger.info("Pipedrive webhook received: action=%s crm_id=%s", action, crm_id)
    updated = 0
    _webhook_processing.active = True
    try:
        for lead in leads:
            from apps.leads.services.lead_activity_log import (
                log_contact_sync,
                snapshot_lead_fields,
            )

            before = snapshot_lead_fields(lead)
            changed = False
            if name:
                name_parts = name.split(" ", 1)
                new_first = name_parts[0]
                new_last = name_parts[1] if len(name_parts) > 1 else ""
                if lead.first_name != new_first or lead.last_name != new_last:
                    lead.first_name = new_first
                    lead.last_name = new_last
                    lead.display_name = name
                    changed = True
            if email and lead.email != email:
                lead.email = email
                changed = True
            if phone and lead.phone != phone:
                lead.phone = phone
                changed = True
            if company and not lead.company:
                lead.company = company
                changed = True
            if custom and crm_fields.apply_inbound_values(lead, custom):
                changed = True
            if changed:
                lead.save()
                log_contact_sync(
                    lead,
                    user=None,
                    source_label="Pipedrive",
                    before=before,
                    force=True,
                )
                updated += 1
    finally:
        _webhook_processing.active = False

    return {"status": "ok", "updated": updated}


# ---------------------------------------------------------------------------
# Webhook registration helpers
# ---------------------------------------------------------------------------

PIPEDRIVE_WEBHOOKS_URL = "https://api.pipedrive.com/v1/webhooks"


def register_webhook(integration, webhook_url: str) -> tuple[bool, str | None]:
    """
    Register a Pipedrive webhook for person events (added, updated, merged).
    Safe to call multiple times. Uses HTTP Basic auth (webhook user +
    generated secret) on the subscription.

    A person webhook already at this URL is replaced rather than kept: a
    reconnect clears the stored secret, and a webhook still signing with the
    old one would fail verification on every delivery.
    """
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    if not integration.webhook_secret:
        integration.webhook_secret = secrets.token_urlsafe(32)
        integration.save(update_fields=["webhook_secret", "updated_at"])

    base = _api_base(integration)
    headers = _api_headers(access_token)

    try:
        existing = requests.get(f"{base}/webhooks", headers=headers, timeout=10)
        if existing.status_code == 200:
            for wh in existing.json().get("data") or []:
                if wh.get("subscription_url") == webhook_url and wh.get("event_object") == "person" and wh.get("id"):
                    requests.delete(f"{base}/webhooks/{wh['id']}", headers=headers, timeout=10)
    except (requests.RequestException, ValueError) as exc:
        logger.warning("Could not clear old Pipedrive webhooks: %s", exc)

    try:
        resp = requests.post(
            f"{base}/webhooks",
            headers=headers,
            json={
                "subscription_url": webhook_url,
                "event_action": "*",
                "event_object": "person",
                "http_auth_user": "webhook",
                "http_auth_password": integration.webhook_secret,
            },
            timeout=15,
        )
        if resp.status_code in (200, 201):
            return True, None
        return False, f"HTTP {resp.status_code}: {resp.text[:300]}"
    except requests.RequestException as exc:
        return False, str(exc)


def verify_pipedrive_webhook_request(request, integration) -> bool:
    """Verify Pipedrive webhook via HTTP Basic auth or X-Pipedrive-Webhook-Secret header."""
    import base64

    secret = (integration.webhook_secret or "").strip()
    if not secret:
        if settings.DEBUG:
            logger.warning("Pipedrive webhook: no webhook_secret; allowing in DEBUG only")
            return True
        return False

    header_secret = request.headers.get("X-Pipedrive-Webhook-Secret")
    if header_secret and hmac.compare_digest(header_secret, secret):
        return True

    auth_header = request.headers.get("Authorization") or ""
    if auth_header.startswith("Basic "):
        try:
            decoded = base64.b64decode(auth_header[6:].strip()).decode("utf-8")
            _, _, password = decoded.partition(":")
            if password and hmac.compare_digest(password, secret):
                return True
        except (ValueError, UnicodeDecodeError):
            pass

    logger.warning("Pipedrive webhook: authentication failed for workspace %s", integration.workspace_id)
    return False
