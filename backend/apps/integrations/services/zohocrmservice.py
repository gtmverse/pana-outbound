"""
Zoho CRM OAuth and CRM sync service.
- Build auth URL, exchange code for tokens, refresh tokens.
- Fetch contacts (paginated) and sync to Lead/Person with source='crm'.
- Two-way sync: push lead changes back to Zoho CRM + webhook (notifications) handler.

NOTE: Zoho splits OAuth token endpoints and API endpoints across regional
data centers (accounts.zoho.com/.eu/.in/.com.cn/.com.au/.jp and the matching
www.zohoapis.* domain). Both domains must be read from Connection.config
(set at connect time) rather than hardcoded, unlike HubSpot's single-region API.
"""
import hashlib
import hmac
import json
import logging
import secrets
import threading

import requests
from urllib.parse import urlencode
from django.conf import settings
from django.utils.dateparse import parse_datetime

logger = logging.getLogger(__name__)
from django.utils import timezone
from datetime import timedelta

# Zoho OAuth / API — domains are per-connection (see Connection.config['accounts_domain']
# and Connection.config['api_domain']), these are fallback defaults only.
ZOHO_DEFAULT_ACCOUNTS_DOMAIN = "https://accounts.zoho.com"
ZOHO_DEFAULT_API_DOMAIN = "https://www.zohoapis.com"

ZOHO_SCOPES = (
    "ZohoCRM.modules.contacts.ALL "
    "ZohoCRM.settings.ALL "
    "ZohoCRM.notifications.ALL"
)

CONTACTS_PAGE_LIMIT = 200  # Zoho max per_page for v2/v3 Contacts module

CONTACT_FIELDS = [
    "First_Name", "Last_Name", "Email", "Phone", "Account_Name", "Title",
    "Mailing_Street", "Mailing_City", "Mailing_State", "Mailing_Country",
    "Website", "Lead_Source",
]


def get_client_id():
    return getattr(settings, "ZOHO_CRM_CLIENT_ID", None)


def get_client_secret():
    return getattr(settings, "ZOHO_CRM_CLIENT_SECRET", None)


def accounts_domain_for_api_domain(api_domain: str) -> str:
    """Map an api domain (www.zohoapis.*) to its matching accounts domain."""
    mapping = {
        "https://www.zohoapis.com": "https://accounts.zoho.com",
        "https://www.zohoapis.eu": "https://accounts.zoho.eu",
        "https://www.zohoapis.in": "https://accounts.zoho.in",
        "https://www.zohoapis.com.cn": "https://accounts.zoho.com.cn",
        "https://www.zohoapis.com.au": "https://accounts.zoho.com.au",
        "https://www.zohoapis.jp": "https://accounts.zoho.jp",
    }
    return mapping.get(api_domain, ZOHO_DEFAULT_ACCOUNTS_DOMAIN)


def generate_auth_url(redirect_uri, state, api_domain=None, optional_scope=None):
    """Build Zoho CRM OAuth 2.0 authorization URL."""
    client_id = get_client_id()
    if not client_id:
        return None
    accounts_domain = accounts_domain_for_api_domain(api_domain or ZOHO_DEFAULT_API_DOMAIN)
    scope = optional_scope or ZOHO_SCOPES
    params = {
        "client_id": client_id,
        "response_type": "code",
        "redirect_uri": redirect_uri,
        "scope": scope,
        "state": state,
        "access_type": "offline",
        "prompt": "consent",
    }
    return f"{accounts_domain}/oauth/v2/auth?{urlencode(params)}"


def exchange_code_for_tokens(code, redirect_uri, api_domain=None):
    """
    Exchange authorization code for access and refresh tokens.
    Returns (data dict, error_message). data has access_token, refresh_token,
    expires_in (seconds), and api_domain (Zoho echoes the caller's actual DC
    back in the token response — prefer that over the one used to build the URL).
    """
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Zoho CRM credentials not configured"

    accounts_domain = accounts_domain_for_api_domain(api_domain or ZOHO_DEFAULT_API_DOMAIN)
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
            f"{accounts_domain}/oauth/v2/token",
            data=payload,
            headers=headers,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        if "error" in data:
            return None, data.get("error")
        if "access_token" not in data:
            return None, "Zoho token response missing access_token"
        return data, None
    except Exception as e:
        return None, str(e)


def refresh_tokens(integration):
    """
    Refresh access token using refresh_token. Updates integration in DB.
    Returns (access_token, error_message). On success error_message is None.
    """
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Zoho CRM credentials not configured"
    refresh_token = integration.refresh_token
    if not refresh_token:
        return None, "No refresh token"

    accounts_domain = accounts_domain_for_api_domain(
        getattr(integration, "api_domain", "")
    )
    payload = {
        "grant_type": "refresh_token",
        "client_id": client_id,
        "client_secret": client_secret,
        "refresh_token": refresh_token,
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    try:
        resp = requests.post(
            f"{accounts_domain}/oauth/v2/token",
            data=payload,
            headers=headers,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        if "error" in data:
            return None, data.get("error")

        # Zoho does NOT reliably return a new refresh_token on refresh — keep the
        # existing one unless a new one is explicitly present.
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
    """Return a valid access token, refreshing if necessary. Zoho tokens are short-lived (~1hr)."""
    if integration.expires_at and timezone.now() + timedelta(minutes=5) < integration.expires_at:
        return integration.access_token, None
    return refresh_tokens(integration)


def _api_domain_for(integration) -> str:
    return getattr(integration, "api_domain", None) or ZOHO_DEFAULT_API_DOMAIN


def fetch_contacts_page(access_token, api_domain, page=1, per_page=CONTACTS_PAGE_LIMIT, extra_fields=()):
    """
    GET /crm/v2/Contacts. Returns (results list, has_more bool, error).
    Zoho paginates with page/per_page rather than a cursor token.

    `extra_fields` (our event fields) are requested too; when Zoho refuses the
    request - a stored field deleted in Zoho - the page is fetched again
    without them rather than failing the sync.
    """
    if extra_fields:
        results, has_more, err = _fetch_contacts_page(access_token, api_domain, page, per_page, extra_fields)
        if not err:
            return results, has_more, err
        logger.warning("Zoho contacts fetch with event fields failed, retrying without: %s", err)
    return _fetch_contacts_page(access_token, api_domain, page, per_page, ())


def _fetch_contacts_page(access_token, api_domain, page, per_page, extra_fields):
    url = f"{api_domain}/crm/v2/Contacts"
    params = {
        "page": page,
        "per_page": per_page,
        "fields": ",".join([*CONTACT_FIELDS, *extra_fields]),
    }
    headers = {"Authorization": f"Zoho-oauthtoken {access_token}"}
    try:
        resp = requests.get(url, params=params, headers=headers, timeout=30)
        if resp.status_code == 204:
            # Zoho returns 204 (no body) when a page has no records
            return [], False, None
        if resp.status_code != 200:
            return [], False, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        results = data.get("data") or []
        has_more = bool((data.get("info") or {}).get("more_records"))
        return results, has_more, None
    except Exception as e:
        return [], False, str(e)


def contact_properties_to_lead_data(contact):
    """Map a Zoho Contacts module record to dict of Lead/Person fields."""
    first = (contact.get("First_Name") or "").strip()
    last = (contact.get("Last_Name") or "").strip()
    email = (contact.get("Email") or "").strip()
    return {
        "first_name": first or "Unknown",
        "last_name": last,
        "display_name": f"{first} {last}".strip() or email or "Unknown",
        "email": email,
        "company": (contact.get("Account_Name", {}) or {}).get("name", "")
        if isinstance(contact.get("Account_Name"), dict)
        else (contact.get("Account_Name") or ""),
        "job_title": (contact.get("Title") or "").strip(),
        "phone": (contact.get("Phone") or "").strip(),
        "address": (contact.get("Mailing_Street") or "").strip(),
        "city": (contact.get("Mailing_City") or "").strip(),
        "state": (contact.get("Mailing_State") or "").strip(),
        "country": (contact.get("Mailing_Country") or "").strip(),
        "website": (contact.get("Website") or "").strip(),
    }


def find_existing_zoho_lead(workspace_id, zoho_id, email=None):
    """
    Find an existing CRM lead in this workspace for a Zoho contact.
    Dedup is workspace-scoped: the same Zoho contact id may exist as separate
    leads in different workspaces, but only one lead per workspace.
    """
    from apps.leads.models import Lead

    if zoho_id:
        lead = Lead.objects.filter(
            workspace_id=workspace_id,
            matched_crm_id=zoho_id,
        ).first()
        if lead:
            return lead

    if email:
        from apps.integrations.services.crm_sync.upsert import find_lead_by_workspace_email

        return find_lead_by_workspace_email(workspace_id, email)

    return None


def apply_zoho_contact_to_lead(lead, raw, event, user, zoho_id):
    """Apply Zoho contact fields to an existing lead row.

    Blank CRM values do not clear fields the form (or another capture) already stored.
    """
    from apps.integrations.services.crm_sync.upsert import (
        claim_provider_on_lead,
        lead_follows_sync_event,
        prefer_incoming_text,
    )
    from apps.leads.services.lead_activity_log import log_contact_sync, snapshot_lead_fields

    before = snapshot_lead_fields(lead)
    channel_before = (lead.event_channel or '').strip()
    crm_before = (lead.matched_crm_id or '').strip()
    if event and lead_follows_sync_event(lead, 'zoho-crm'):
        lead.workspace = event.workspace
        lead.workspace_assignment_source = 'explicit'
        lead.event = event
        lead.event_name = event.name
        lead.event_date = event.start_date
    if not (lead.source or '').strip():
        lead.source = 'crm'
    if user and not lead.captured_by_id:
        lead.captured_by = user
    email = (raw.get('email') or '').strip()
    lead.first_name = prefer_incoming_text(
        raw.get('first_name'), lead.first_name, default='Unknown', ignore=('unknown',),
    )
    lead.last_name = prefer_incoming_text(raw.get('last_name'), lead.last_name)
    lead.display_name = prefer_incoming_text(
        raw.get('display_name'),
        lead.display_name,
        default=lead.first_name or 'Unknown',
        ignore=('unknown', email),
    )
    if email:
        lead.email = email
    lead.company = prefer_incoming_text(raw.get('company'), lead.company)
    lead.job_title = prefer_incoming_text(raw.get('job_title'), lead.job_title)
    lead.phone = prefer_incoming_text(raw.get('phone'), lead.phone)
    lead.country = prefer_incoming_text(raw.get('country'), lead.country)
    lead.city = prefer_incoming_text(raw.get('city'), lead.city)
    lead.website = prefer_incoming_text(raw.get('website'), lead.website)
    claim_provider_on_lead(lead, 'zoho-crm', zoho_id)
    payload = dict(lead.raw_payload or {})
    payload.update({'zoho_sync': True, 'zoho_id': zoho_id})
    lead.raw_payload = payload
    channel_after = (lead.event_channel or '').strip()
    crm_after = (lead.matched_crm_id or '').strip()
    newly_linked = (not channel_before and bool(channel_after)) or (
        not crm_before and bool(crm_after)
    )
    lead.save()
    log_contact_sync(
        lead,
        user=user,
        source_label='Zoho CRM',
        before=before,
        force=newly_linked,
    )


def build_zoho_lead_create_kwargs(raw, event, user, person, zoho_id, email):
    """Kwargs for creating a new lead from a Zoho contact."""
    return {
        'workspace': event.workspace,
        'workspace_assignment_source': 'explicit',
        'event': event,
        'person': person,
        'event_name': event.name,
        'event_date': event.start_date,
        'event_channel': 'zoho-crm',
        'source': 'crm',
        'captured_by': user,
        'first_name': raw.get('first_name') or 'Unknown',
        'last_name': raw.get('last_name', ''),
        'display_name': raw.get('display_name', ''),
        'email': email,
        'company': raw.get('company', ''),
        'job_title': raw.get('job_title', ''),
        'phone': raw.get('phone', ''),
        'country': raw.get('country', ''),
        'city': raw.get('city', ''),
        'website': raw.get('website', '') or '',
        'matched_crm_id': zoho_id,
        'raw_payload': {'zoho_sync': True, 'zoho_id': zoho_id},
    }


def sync_contacts_to_leads(workspace_id, event_id, user, limit: int | None = None):
    """
    Fetch Zoho CRM contacts for the workspace's integration and create/update
    Lead and Person records up to the specified limit.

    Dedup key: (workspace_id, matched_crm_id), with a CRM email fallback inside
    the same workspace for legacy rows missing matched_crm_id.

    Returns dict: created, updated, skipped, errors (list of strings).
    """
    from apps.integrations.services.credential_resolver import resolve_zoho_crm_auth
    from apps.events.models import Event

    result = {"created": 0, "updated": 0, "skipped": 0, "errors": []}

    integration = resolve_zoho_crm_auth(workspace_id)
    if integration is None:
        result["errors"].append("Zoho CRM is not connected for this workspace.")
        return result

    try:
        event = Event.objects.get(id=event_id, workspace_id=workspace_id)
    except Event.DoesNotExist:
        result["errors"].append("Event not found.")
        return result

    access_token, err = get_valid_access_token(integration)
    if err:
        result["errors"].append(f"Zoho CRM token error: {err}")
        return result

    from apps.integrations.services import crm_fields, zoho_crm_fields
    from apps.integrations.services.crm_sync.sync_guard import crm_sync_guard

    api_domain = _api_domain_for(integration)
    field_map = crm_fields.stored_field_map(integration, zoho_crm_fields.CONFIG_KEY)
    extra_fields = zoho_crm_fields.field_names(field_map)
    page = 1
    # The guard keeps the leads this sync saves from being pushed straight back.
    with crm_sync_guard():
        while True:
            results, has_more, err = fetch_contacts_page(
                access_token, api_domain, page=page, extra_fields=extra_fields
            )
            if err:
                result["errors"].append(err)
                break
            _sync_zoho_contacts_page(results, result, workspace_id, event, user, limit, field_map)

            total_seen = result["created"] + result["updated"] + result["skipped"]
            if limit is not None and total_seen >= limit:
                break

            if not has_more:
                break
            page += 1

    return result


def _sync_zoho_contacts_page(results, result, workspace_id, event, user, limit, field_map):
    """Upsert one page of Zoho contacts into leads, event fields included."""
    from apps.integrations.services import crm_fields, zoho_crm_fields
    from apps.leads.models import Lead
    from apps.leads.services.person_merge import get_or_create_person_by_email

    for contact in results:
        total_seen = result["created"] + result["updated"] + result["skipped"]
        if limit is not None and total_seen >= limit:
            break
        zoho_id = str(contact.get("id") or "")
        raw = contact_properties_to_lead_data(contact)
        email = (raw.get("email") or "").strip()
        if not email:
            result["skipped"] += 1
            continue

        person, _ = get_or_create_person_by_email(
            email,
            defaults={
                "full_name": raw.get("display_name") or email,
                "current_company": raw.get("company") or "",
                "current_title": raw.get("job_title") or "",
            },
        )
        if raw.get("display_name") or raw.get("company") or raw.get("job_title"):
            person.full_name = raw.get("display_name") or person.full_name
            person.current_company = raw.get("company") or person.current_company
            person.current_title = raw.get("job_title") or person.current_title
            person.save(update_fields=["full_name", "current_company", "current_title", "updated_at"])

        existing = find_existing_zoho_lead(workspace_id, zoho_id, email=email)
        if existing:
            apply_zoho_contact_to_lead(existing, raw, event, user, zoho_id)
            lead = existing
            result["updated"] += 1
        else:
            lead = Lead.objects.create(
                **build_zoho_lead_create_kwargs(
                    raw, event, user, person, zoho_id, email
                )
            )
            from apps.leads.services.lead_activity_log import log_lead_created

            log_lead_created(lead, user=user, via='Zoho CRM')
            result["created"] += 1

        if field_map:
            try:
                crm_fields.save_inbound_values(lead, zoho_crm_fields.extract_custom_values(contact, field_map))
            except Exception as exc:
                logger.exception("Could not apply Zoho event fields to lead %s", lead.id)
                result["errors"].append(f"lead {lead.id}: {str(exc)[:200]}")


def get_contact_stats(integration) -> tuple[dict | None, str | None]:
    """Get total Zoho contact count and estimation of those with emails."""
    access_token, err = get_valid_access_token(integration)
    if err:
        return None, err
    api_domain = _api_domain_for(integration)
    headers = {"Authorization": f"Zoho-oauthtoken {access_token}"}

    total_count = 0
    try:
        count_resp = requests.get(
            f"{api_domain}/crm/v2/Contacts/actions/count",
            headers=headers,
            timeout=15,
        )
        if count_resp.status_code == 200:
            count_data = count_resp.json()
            count_val = count_data.get("count")
            if count_val is not None:
                total_count = int(count_val)
        elif count_resp.status_code == 204:
            total_count = 0
    except Exception as e:
        logger.warning("Failed to get total contact count from Zoho: %s", e)

    # Fetch up to 1000 contacts to check how many have emails
    has_email_count = 0
    fetched_total = 0
    page = 1
    has_more = True

    while has_more and fetched_total < 1000:
        results, has_more, err = fetch_contacts_page(
            access_token, api_domain, page=page, per_page=200
        )
        if err:
            break
        if not results:
            break
        for contact in results:
            email = (contact.get("Email") or "").strip()
            if email:
                has_email_count += 1
        fetched_total += len(results)
        page += 1

    if total_count == 0 or total_count < fetched_total:
        total_count = fetched_total

    if total_count > fetched_total and fetched_total > 0:
        ratio = has_email_count / fetched_total
        has_email_count = int(total_count * ratio)

    return {
        "total_contacts": total_count,
        "has_email_contacts": has_email_count,
    }, None


# ---------------------------------------------------------------------------

# Two-way sync: App → Zoho CRM
# ---------------------------------------------------------------------------

_webhook_processing = threading.local()


def is_processing_webhook() -> bool:
    return bool(getattr(_webhook_processing, "active", False))


_MAX_CUSTOM_FIELD_RETRIES = 3


def _zoho_record_ok(record: dict) -> bool:
    return record.get("status") == "success" or record.get("code") == "SUCCESS"


def _send_zoho_contact(method: str, url: str, access_token: str, fields: dict, custom: dict):
    """
    Create or update one Contacts record. An event field Zoho names in its
    error (a deleted field, a picklist value it refuses) is dropped and the
    record sent again, so it never costs the standard fields.

    Returns (record, error): the per-record result on success.
    """
    from apps.integrations.services import zoho_crm_fields

    custom = dict(custom)
    headers = {
        "Authorization": f"Zoho-oauthtoken {access_token}",
        "Content-Type": "application/json",
    }
    send = requests.post if method == "POST" else requests.put
    for _ in range(_MAX_CUSTOM_FIELD_RETRIES + 1):
        try:
            resp = send(url, headers=headers, json={"data": [{**fields, **custom}]}, timeout=15)
        except requests.RequestException as exc:
            return None, str(exc)
        try:
            record = ((resp.json() or {}).get("data") or [{}])[0]
        except ValueError:
            record = {}
        if resp.status_code in (200, 201) and _zoho_record_ok(record):
            return record, None
        rejected = zoho_crm_fields.rejected_field_names(record) & set(custom)
        if not rejected:
            if record.get("message"):
                return None, str(record["message"])
            return None, f"HTTP {resp.status_code}: {resp.text[:300]}"
        logger.warning("Zoho rejected %s, retrying without it: %s", sorted(rejected), record.get("message"))
        for name in rejected:
            custom.pop(name, None)
    return None, "Zoho kept rejecting the record's custom fields"


def push_lead_to_zoho(integration, lead) -> tuple[bool, str | None]:
    """
    Push a local lead's changes back to the matching Zoho Contacts record.
    If no Zoho contact ID exists on this lead:
      - Search by email first, link if found, then update
      - Otherwise, create a new contact and link it
    """
    from apps.integrations.services import zoho_crm_fields
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider, record_crm_link

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    api_domain = _api_domain_for(integration)
    crm_id = get_crm_id_for_provider(lead, "zoho-crm")

    fields: dict = {}
    if lead.first_name:
        fields["First_Name"] = lead.first_name
    if lead.last_name:
        fields["Last_Name"] = lead.last_name
    else:
        fields["Last_Name"] = "Unknown"
    if lead.email:
        fields["Email"] = lead.email
    if lead.phone:
        fields["Phone"] = lead.phone
    if lead.company:
        fields["Account_Name"] = lead.company
    if lead.job_title:
        fields["Title"] = lead.job_title

    # The event fields (crm_fields), provisioned on demand for a connection
    # made before field provisioning existed.
    custom = zoho_crm_fields.custom_fields_for_lead(
        lead, zoho_crm_fields.resolve_field_map(integration, access_token)
    )

    # Search by email if we don't have a contact ID
    if not crm_id:
        email = (lead.email or "").strip()
        if not email:
            return False, "Email is required to search or create a Zoho contact"

        headers = {"Authorization": f"Zoho-oauthtoken {access_token}"}
        try:
            search_resp = requests.get(
                f"{api_domain}/crm/v2/Contacts/search",
                params={"criteria": f"(Email:equals:{email})"},
                headers=headers,
                timeout=15,
            )
            if search_resp.status_code == 200:
                body = search_resp.json() or {}
                records = body.get("data") or []
                if records:
                    crm_id = str(records[0].get("id") or "")
                    if crm_id:
                        record_crm_link(lead, "zoho-crm", crm_id)
            elif search_resp.status_code not in (204, 404):
                return False, f"Search failed with HTTP {search_resp.status_code}"
        except requests.RequestException as exc:
            return False, f"Search error: {exc}"

    # If still no contact ID, create one
    if not crm_id:
        record, create_err = _send_zoho_contact(
            "POST", f"{api_domain}/crm/v2/Contacts", access_token, fields, custom
        )
        if create_err:
            return False, create_err
        new_id = str((record.get("details") or {}).get("id") or "")
        if not new_id:
            return False, "Zoho create response missing contact id"
        record_crm_link(lead, "zoho-crm", new_id)
        logger.info("Zoho create OK for lead %s → contact %s", lead.id, new_id)
        return True, None

    # Update existing contact
    _, update_err = _send_zoho_contact(
        "PUT", f"{api_domain}/crm/v2/Contacts/{crm_id}", access_token, fields, custom
    )
    if update_err:
        logger.warning("Zoho push failed for lead %s: %s", lead.id, update_err)
        return False, update_err
    logger.info("Zoho push OK for lead %s → contact %s", lead.id, crm_id)
    record_crm_link(lead, "zoho-crm", crm_id)
    return True, None


def push_leads_to_zoho_crm(workspace_id, lead_ids, user=None) -> dict:
    """
    Push one or more workspace leads to Zoho CRM (create, link, or update contacts).
    """
    from apps.integrations.services.credential_resolver import resolve_zoho_crm_auth
    from apps.leads.services.crm_push import bulk_push_leads

    return bulk_push_leads(
        workspace_id,
        lead_ids,
        provider="zoho-crm",
        resolve_auth=resolve_zoho_crm_auth,
        push_one=push_lead_to_zoho,
        user=user,
    )


# ---------------------------------------------------------------------------
# Two-way sync: Zoho CRM → App (notifications / webhook handler)
# ---------------------------------------------------------------------------
#
# NOTE: Zoho's Notifications (webhook) API does not sign the payload the way
# HubSpot does (no HMAC header). Verification instead relies on a caller-chosen
# `token` value supplied when the watch channel is registered, which Zoho
# echoes back as a query param on every notification callback. Confirm this
# against current Zoho CRM Notifications API docs before relying on it as your
# only verification mechanism — consider also allow-listing Zoho's published
# outbound IP ranges if available for your account's DC.

WEBHOOK_SECRET_KEY = "webhook_secret"


def _supplied_zoho_token(request) -> str:
    """
    The token on a Zoho notification. Zoho echoes the channel's token in the
    JSON body; a query parameter or header is accepted too.
    """
    supplied = request.GET.get("token") or request.headers.get("X-Zoho-Webhook-Token") or ""
    if supplied:
        return str(supplied)
    try:
        body = json.loads(request.body or b"{}")
    except (ValueError, TypeError):
        return ""
    return str(body.get("token") or "") if isinstance(body, dict) else ""


def verify_zoho_webhook_request(request, connection=None) -> bool:
    """
    Verify an inbound Zoho CRM notification by the token its watch channel was
    registered with: the connection's own secret, or - for a channel
    registered before per-connection secrets - the server-wide
    ZOHO_CRM_WEBHOOK_TOKEN.
    """
    expected = [
        str((getattr(connection, "credentials", None) or {}).get(WEBHOOK_SECRET_KEY) or ""),
        str(getattr(settings, "ZOHO_CRM_WEBHOOK_TOKEN", "") or ""),
    ]
    expected = [token for token in expected if token]
    if not expected:
        if settings.DEBUG:
            logger.warning("Zoho webhook: no webhook token configured; allowing in DEBUG only")
            return True
        logger.error("Zoho webhook rejected: no webhook token configured")
        return False

    supplied = _supplied_zoho_token(request)
    return bool(supplied) and any(hmac.compare_digest(token, supplied) for token in expected)


def handle_contact_event(connection, payload: dict) -> dict:
    """
    Process a Zoho CRM Contacts notification event.
    """
    return handle_contact_webhook(connection.workspace, payload)


def handle_contact_webhook(workspace, payload: dict) -> dict:
    """
    Process a Zoho CRM Contacts notification payload (create/edit event).
    Finds local leads by matched_crm_id and updates changed fields.

    Zoho's notification payload shape depends on which module/event you
    subscribed to at watch-channel registration — this assumes the common
    shape of {"module": "Contacts", "ids": [...] } and re-fetches the
    contacts by id, since Zoho notifications typically don't include full
    field diffs the way HubSpot's propertyChange events do.
    """
    from apps.integrations.services.credential_resolver import resolve_zoho_crm_auth

    updated = 0
    _webhook_processing.active = True
    try:
        contact_ids = [str(i) for i in (payload.get("ids") or [])]
        if not contact_ids:
            return {"status": "ok", "updated": 0}

        integration = resolve_zoho_crm_auth(workspace.id)
        if integration is None:
            return {"status": "error", "message": "Zoho CRM not connected"}

        access_token, err = get_valid_access_token(integration)
        if err:
            return {"status": "error", "message": err}

        from apps.integrations.services import crm_fields, zoho_crm_fields

        api_domain = _api_domain_for(integration)
        headers = {"Authorization": f"Zoho-oauthtoken {access_token}"}
        field_map = crm_fields.stored_field_map(integration, zoho_crm_fields.CONFIG_KEY)
        extra_fields = zoho_crm_fields.field_names(field_map)

        for zoho_id in contact_ids:
            resp = requests.get(
                f"{api_domain}/crm/v2/Contacts/{zoho_id}",
                params={"fields": ",".join([*CONTACT_FIELDS, *extra_fields])},
                headers=headers,
                timeout=15,
            )
            if resp.status_code != 200 and extra_fields:
                # A stored event field deleted in Zoho; read the rest.
                resp = requests.get(
                    f"{api_domain}/crm/v2/Contacts/{zoho_id}",
                    params={"fields": ",".join(CONTACT_FIELDS)},
                    headers=headers,
                    timeout=15,
                )
            if resp.status_code != 200:
                continue
            records = (resp.json() or {}).get("data") or []
            if not records:
                continue
            raw = contact_properties_to_lead_data(records[0])
            custom = zoho_crm_fields.extract_custom_values(records[0], field_map) if field_map else None

            leads = crm_fields.leads_for_crm_record(workspace.id, "zoho-crm", zoho_id)
            for lead in leads:
                from apps.leads.services.lead_activity_log import (
                    log_contact_sync,
                    snapshot_lead_fields,
                )

                before = snapshot_lead_fields(lead)
                changed = False
                if raw["first_name"] and raw["first_name"] != lead.first_name:
                    lead.first_name = raw["first_name"]
                    changed = True
                if raw["last_name"] and raw["last_name"] != lead.last_name:
                    lead.last_name = raw["last_name"]
                    changed = True
                if changed:
                    lead.display_name = f"{lead.first_name} {lead.last_name}".strip()
                if raw["email"] and raw["email"] != lead.email:
                    lead.email = raw["email"]
                    changed = True
                if raw["phone"] and raw["phone"] != lead.phone:
                    lead.phone = raw["phone"]
                    changed = True
                if raw["company"] and raw["company"] != lead.company:
                    lead.company = raw["company"]
                    changed = True
                if raw["job_title"] and raw["job_title"] != lead.job_title:
                    lead.job_title = raw["job_title"]
                    changed = True
                if custom and crm_fields.apply_inbound_values(lead, custom):
                    changed = True
                if changed:
                    lead.save()
                    log_contact_sync(
                        lead,
                        user=None,
                        source_label="Zoho CRM",
                        before=before,
                        force=True,
                    )
                    updated += 1
                    logger.info("Zoho webhook updated lead %s ← contact %s", lead.id, zoho_id)
    finally:
        _webhook_processing.active = False

    return {"status": "ok", "updated": updated}


# ---------------------------------------------------------------------------
# Webhook registration via Zoho Notifications API
# ---------------------------------------------------------------------------

WATCH_EVENTS = ["Contacts.create", "Contacts.edit", "Contacts.delete"]
# Zoho caps a channel's life; it is renewed well before this runs out
# (renew_webhook, run by integrations.renew_zoho_crm_webhooks).
CHANNEL_LIFETIME = timedelta(days=1)
RENEW_WHEN_LEFT = timedelta(hours=12)
CONFIG_CHANNEL_ID = "webhook_channel_id"
CONFIG_CHANNEL_EXPIRY = "webhook_channel_expiry"
CONFIG_NOTIFY_URL = "webhook_notify_url"


def _connection_of(integration):
    return getattr(integration, "connection", integration)


def _ensure_webhook_secret(connection) -> str:
    """The connection's own channel token (Zoho allows up to 50 characters)."""
    secret = str((connection.credentials or {}).get(WEBHOOK_SECRET_KEY) or "")
    if secret:
        return secret
    secret = secrets.token_urlsafe(24)
    credentials = dict(connection.credentials or {})
    credentials[WEBHOOK_SECRET_KEY] = secret
    connection.credentials = credentials
    connection.save(update_fields=["credentials", "updated_at"])
    return secret


def _watch_body(channel_id: int, webhook_url: str, token: str) -> dict:
    expiry = (timezone.now() + CHANNEL_LIFETIME).replace(microsecond=0).isoformat()
    return {
        "watch": [
            {
                "channel_id": channel_id,
                "events": WATCH_EVENTS,
                "channel_expiry": expiry,
                "notify_url": webhook_url,
                "token": token,
            }
        ]
    }


def _watch_ok(resp) -> tuple[bool, str | None]:
    if resp.status_code not in (200, 201):
        return False, f"HTTP {resp.status_code}: {resp.text[:300]}"
    try:
        result = ((resp.json() or {}).get("watch") or [{}])[0]
    except ValueError:
        return False, "Zoho returned an unreadable response"
    if result.get("status") == "success" or result.get("code") == "SUCCESS":
        return True, None
    return False, str(result.get("message") or "Zoho reported non-success status")


def _remember_channel(connection, channel_id: int, body: dict, webhook_url: str) -> None:
    config = dict(connection.config or {})
    config[CONFIG_CHANNEL_ID] = channel_id
    config[CONFIG_CHANNEL_EXPIRY] = body["watch"][0]["channel_expiry"]
    config[CONFIG_NOTIFY_URL] = webhook_url
    connection.config = config
    connection.save(update_fields=["config", "updated_at"])


def _disable_channel(api_domain: str, headers: dict, channel_id) -> None:
    try:
        requests.delete(
            f"{api_domain}/crm/v2/actions/watch",
            headers=headers,
            params={"channel_ids": str(channel_id)},
            timeout=15,
        )
    except requests.RequestException as exc:
        logger.warning("Could not disable Zoho channel %s: %s", channel_id, exc)


def register_webhook(integration, webhook_url: str) -> tuple[bool, str | None]:
    """
    Register a Zoho CRM Notifications "watch" channel for Contacts
    create/edit/delete, with the connection's own token. The channel it
    replaces (if any) is disabled, so re-registering never doubles events.

    Zoho channels expire; renew_webhook keeps this one alive.
    """
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "No access token"

    connection = _connection_of(integration)
    token = _ensure_webhook_secret(connection)
    api_domain = _api_domain_for(integration).rstrip("/")
    headers = {
        "Authorization": f"Zoho-oauthtoken {access_token}",
        "Content-Type": "application/json",
    }

    # Zoho expects channel_id as BIGINT (integer)
    channel_id = secrets.randbelow(9_000_000_000_000_000_000) + 1
    body = _watch_body(channel_id, webhook_url, token)
    try:
        resp = requests.post(f"{api_domain}/crm/v2/actions/watch", headers=headers, json=body, timeout=15)
    except requests.RequestException as exc:
        return False, str(exc)
    ok, watch_err = _watch_ok(resp)
    if not ok:
        return False, watch_err

    previous = (connection.config or {}).get(CONFIG_CHANNEL_ID)
    _remember_channel(connection, channel_id, body, webhook_url)
    if previous and previous != channel_id:
        _disable_channel(api_domain, headers, previous)
    return True, None


def channel_needs_renewal(connection) -> bool:
    expiry = parse_datetime(str((connection.config or {}).get(CONFIG_CHANNEL_EXPIRY) or ""))
    return expiry is None or expiry - timezone.now() < RENEW_WHEN_LEFT


def renew_webhook(integration) -> tuple[bool, str | None]:
    """
    Push the watch channel's expiry forward. Zoho updates the channel in
    place; when it will not (the channel already lapsed or was removed), a
    new channel is registered at the same URL.
    """
    connection = _connection_of(integration)
    config = connection.config or {}
    channel_id = config.get(CONFIG_CHANNEL_ID)
    webhook_url = config.get(CONFIG_NOTIFY_URL)
    if not channel_id or not webhook_url:
        return False, "No Zoho webhook channel registered"

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "No access token"

    token = _ensure_webhook_secret(connection)
    api_domain = _api_domain_for(integration).rstrip("/")
    headers = {
        "Authorization": f"Zoho-oauthtoken {access_token}",
        "Content-Type": "application/json",
    }
    body = _watch_body(int(channel_id), webhook_url, token)
    try:
        resp = requests.patch(f"{api_domain}/crm/v2/actions/watch", headers=headers, json=body, timeout=15)
        ok, _ = _watch_ok(resp)
    except requests.RequestException:
        ok = False
    if ok:
        _remember_channel(connection, int(channel_id), body, webhook_url)
        return True, None

    logger.info("Zoho channel %s could not be extended; registering a new one", channel_id)
    return register_webhook(integration, webhook_url)
