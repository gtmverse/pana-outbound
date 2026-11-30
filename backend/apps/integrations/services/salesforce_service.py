"""
Salesforce CRM OAuth 2.0 service.
- Build auth URL, exchange code for tokens, refresh tokens.
- Fetch Contacts via SOQL, sync to Lead/Person with source='salesforce'.
- Two-way sync: push lead changes to Salesforce + Outbound Message webhook handler.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import secrets
import threading
import xml.etree.ElementTree as ET
from datetime import timedelta
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)

SALESFORCE_AUTH_BASE = "https://login.salesforce.com/services/oauth2/authorize"
SALESFORCE_TOKEN_URL = "https://login.salesforce.com/services/oauth2/token"
SALESFORCE_API_VERSION = "v59.0"

SALESFORCE_SCOPES = "api id refresh_token offline_access"

CONTACTS_PAGE_SIZE = 200

OAUTH_CLIENT_ID_KEY = "oauth_client_id"
OAUTH_CLIENT_SECRET_KEY = "oauth_client_secret"


# ---------------------------------------------------------------------------
# Settings helpers
# ---------------------------------------------------------------------------

def get_global_client_id() -> str:
    return getattr(settings, "SALESFORCE_CLIENT_ID", "")


def get_global_client_secret() -> str:
    return getattr(settings, "SALESFORCE_CLIENT_SECRET", "")


def get_client_id() -> str:
    """Backward-compatible global client id helper."""
    return get_global_client_id()


def get_client_secret() -> str:
    """Backward-compatible global client secret helper."""
    return get_global_client_secret()


def get_redirect_uri() -> str:
    return getattr(settings, "SALESFORCE_REDIRECT_URI", "")


def get_workspace_salesforce_connection(workspace_id):
    from apps.integrations.models import Connection

    if not workspace_id:
        return None
    return (
        Connection.objects.filter(
            workspace_id=workspace_id,
            provider_key="salesforce",
            external_account_id="",
        )
        .order_by("-updated_at")
        .first()
    )


def resolve_oauth_app_credentials(
    workspace_id=None,
    connection=None,
) -> tuple[str, str]:
    """
    Resolve Salesforce Connected App credentials for a workspace.

    Prefers encrypted per-workspace oauth_client_id/secret, then global env.
    """
    client_id = ""
    client_secret = ""

    conn = connection
    if conn is None and workspace_id:
        conn = get_workspace_salesforce_connection(workspace_id)

    if conn is not None:
        creds = conn.credentials or {}
        client_id = (creds.get(OAUTH_CLIENT_ID_KEY) or "").strip()
        client_secret = (creds.get(OAUTH_CLIENT_SECRET_KEY) or "").strip()

    if not client_id:
        client_id = get_global_client_id().strip()
    if not client_secret:
        client_secret = get_global_client_secret().strip()

    return client_id, client_secret


def persist_oauth_app_credentials(workspace, user, client_id: str, client_secret: str):
    """Store Connected App consumer key/secret for a workspace before OAuth."""
    from apps.integrations.models import AuthType, Connection, ConnectionStatus

    client_id = (client_id or "").strip()
    client_secret = (client_secret or "").strip()
    if not client_id or not client_secret:
        raise ValueError("Salesforce Consumer Key and Consumer Secret are required")

    connection, created = Connection.objects.get_or_create(
        workspace=workspace,
        provider_key="salesforce",
        external_account_id="",
        defaults={
            "created_by": user,
            "auth_type": AuthType.OAUTH2,
            "status": ConnectionStatus.DISCONNECTED,
        },
    )
    if created:
        connection.created_by = user

    creds = dict(connection.credentials or {})
    creds[OAUTH_CLIENT_ID_KEY] = client_id
    creds[OAUTH_CLIENT_SECRET_KEY] = client_secret
    connection.credentials = creds
    if connection.status != ConnectionStatus.CONNECTED:
        connection.status = ConnectionStatus.DISCONNECTED
    connection.save(update_fields=["credentials", "status", "created_by", "updated_at"])
    return connection


# ---------------------------------------------------------------------------
# OAuth helpers
# ---------------------------------------------------------------------------

def pkce_code_verifier(state: str) -> str:
    """
    PKCE verifier bound to the OAuth state (HMAC with SECRET_KEY), so the
    callback can recreate it without storing it. 43 url-safe chars.

    New Salesforce orgs / External Client Apps require PKCE and it cannot be
    turned off ("missing required code challenge"); orgs that don't require it
    accept it too.
    """
    digest = hmac.new(
        settings.SECRET_KEY.encode(),
        f"salesforce-pkce:{state}".encode(),
        hashlib.sha256,
    ).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def pkce_code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def generate_auth_url(
    redirect_uri: str,
    state: str,
    *,
    client_id: str | None = None,
) -> str | None:
    resolved_client_id = (client_id or "").strip() or get_global_client_id()
    if not resolved_client_id:
        return None
    params = {
        "response_type": "code",
        "client_id": resolved_client_id,
        "redirect_uri": redirect_uri,
        "scope": SALESFORCE_SCOPES,
        "state": state,
        "code_challenge": pkce_code_challenge(pkce_code_verifier(state)),
        "code_challenge_method": "S256",
    }
    return f"{SALESFORCE_AUTH_BASE}?{urlencode(params)}"


def exchange_code_for_tokens(
    code: str,
    redirect_uri: str,
    *,
    client_id: str | None = None,
    client_secret: str | None = None,
    state: str | None = None,
) -> tuple[dict | None, str | None]:
    """Exchange authorization code for access + refresh tokens."""
    resolved_client_id, resolved_client_secret = client_id, client_secret
    if not resolved_client_id or not resolved_client_secret:
        resolved_client_id, resolved_client_secret = resolve_oauth_app_credentials()
    data = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "client_id": resolved_client_id,
        "client_secret": resolved_client_secret,
    }
    if state:
        data["code_verifier"] = pkce_code_verifier(state)
    try:
        resp = requests.post(
            SALESFORCE_TOKEN_URL,
            data=data,
            timeout=30,
        )
        if resp.status_code != 200:
            return None, f"HTTP {resp.status_code}: {resp.text[:300]}"
        return resp.json(), None
    except requests.RequestException as exc:
        return None, str(exc)


def refresh_tokens(integration) -> tuple[str | None, str | None]:
    """Refresh the access token using the stored refresh token."""
    refresh_token = integration.refresh_token
    if not refresh_token:
        return None, "No refresh token stored"

    client_id = getattr(integration, "oauth_client_id", "") or ""
    client_secret = getattr(integration, "oauth_client_secret", "") or ""
    if not client_id or not client_secret:
        workspace_id = getattr(getattr(integration, "connection", None), "workspace_id", None)
        if workspace_id is None and hasattr(integration, "_connection"):
            workspace_id = integration._connection.workspace_id
        client_id, client_secret = resolve_oauth_app_credentials(workspace_id=workspace_id)

    try:
        resp = requests.post(
            SALESFORCE_TOKEN_URL,
            data={
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
                "client_id": client_id,
                "client_secret": client_secret,
            },
            timeout=30,
        )
        if resp.status_code != 200:
            return None, f"HTTP {resp.status_code}: {resp.text[:300]}"

        data = resp.json()
        new_token = data.get("access_token", "")
        integration.access_token_encrypted = new_token
        # Salesforce tokens don't always return expires_in; use 2-hour default
        integration.expires_at = timezone.now() + timedelta(hours=2)
        update_fields = ["access_token_encrypted", "expires_at", "updated_at"]
        # Refresh Token Rotation (enforced on new orgs): the old refresh token is
        # invalidated, so the new one must be stored or the next refresh fails.
        rotated = data.get("refresh_token")
        if rotated:
            integration.refresh_token_encrypted = rotated
            update_fields.insert(1, "refresh_token_encrypted")
        integration.save(update_fields=update_fields)
        return new_token, None
    except requests.RequestException as exc:
        return None, str(exc)


def get_valid_access_token(integration) -> tuple[str | None, str | None]:
    """Return a valid access token, refreshing if necessary."""
    if integration.expires_at and integration.expires_at > timezone.now() + timedelta(minutes=5):
        return integration.access_token, None
    return refresh_tokens(integration)


# ---------------------------------------------------------------------------
# API helpers
# ---------------------------------------------------------------------------

def _api_base(integration) -> str:
    instance_url = (integration.instance_url or "").rstrip("/")
    return f"{instance_url}/services/data/{SALESFORCE_API_VERSION}"


def _api_headers(access_token: str) -> dict:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }


# ---------------------------------------------------------------------------
# Contact fetching (SOQL)
# ---------------------------------------------------------------------------

def _soql_query(integration, access_token: str, soql: str) -> tuple[list, bool]:
    """Run a SOQL query and return (records, has_more)."""
    base = _api_base(integration)
    try:
        resp = requests.get(
            f"{base}/query/",
            headers=_api_headers(access_token),
            params={"q": soql},
            timeout=30,
        )
        if resp.status_code != 200:
            logger.warning("Salesforce SOQL failed (%s): %s", resp.status_code, resp.text[:300])
            return [], False
        data = resp.json()
        return data.get("records") or [], not data.get("done", True)
    except requests.RequestException as exc:
        logger.exception("Salesforce SOQL error: %s", exc)
        return [], False


def fetch_contacts_page(
    integration, access_token: str, offset: int = 0, limit: int = CONTACTS_PAGE_SIZE
) -> tuple[list, bool]:
    """Fetch a page of Contact records via SOQL."""
    soql = (
        "SELECT Id, FirstName, LastName, Email, Phone, Title, Account.Name "
        f"FROM Contact WHERE IsDeleted = false "
        f"ORDER BY LastModifiedDate DESC "
        f"LIMIT {limit} OFFSET {offset}"
    )
    return _soql_query(integration, access_token, soql)


def fetch_leads_page(
    integration, access_token: str, offset: int = 0, limit: int = CONTACTS_PAGE_SIZE
) -> tuple[list, bool]:
    """Fetch a page of Salesforce Lead records via SOQL."""
    soql = (
        "SELECT Id, FirstName, LastName, Email, Phone, Title, Company "
        f"FROM Lead WHERE IsDeleted = false AND IsConverted = false "
        f"ORDER BY LastModifiedDate DESC "
        f"LIMIT {limit} OFFSET {offset}"
    )
    return _soql_query(integration, access_token, soql)


# ---------------------------------------------------------------------------
# One-way sync: Salesforce → App
# ---------------------------------------------------------------------------

def _normalize_sf_record(record: dict, sf_type: str) -> dict:
    """Normalize a Salesforce Contact or Lead record to a common shape."""
    if sf_type == "Contact":
        account = record.get("Account") or {}
        company = (account.get("Name") or "").strip() if isinstance(account, dict) else ""
    else:
        company = (record.get("Company") or "").strip()
    return {
        "crm_id": str(record.get("Id") or ""),
        "first_name": (record.get("FirstName") or "").strip(),
        "last_name": (record.get("LastName") or "").strip(),
        "email": (record.get("Email") or "").strip().lower(),
        "phone": (record.get("Phone") or "").strip(),
        "title": (record.get("Title") or "").strip(),
        "company": company,
        "linkedin_url": (record.get("LinkedIn_URL__c") or "").strip(),
    }


def sync_contacts(workspace, event, user) -> dict:
    """
    Pull Salesforce Contacts AND Leads and create/update local Leads for the given event.
    Returns {"created": N, "updated": N, "total": N}.
    """
    from apps.integrations.services.credential_resolver import resolve_salesforce_auth
    from apps.leads.models import Lead, Person
    from apps.leads.services.lead_status_service import get_default_status_slug
    from apps.leads.services.person_merge import get_or_create_person_by_email

    integration = resolve_salesforce_auth(workspace.id)
    if integration is None:
        return {"error": "Salesforce not connected"}

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return {"error": err or "Could not get access token"}

    created_count = 0
    updated_count = 0

    # Pull both Salesforce Contacts and Salesforce Leads
    sources = [("Contact", fetch_contacts_page), ("Lead", fetch_leads_page)]

    for sf_type, fetch_fn in sources:
        offset = 0
        while True:
            records, has_more = fetch_fn(integration, access_token, offset)
            logger.info("Salesforce %s sync: fetched %d records (offset=%d)", sf_type, len(records), offset)

            for record in records:
                r = _normalize_sf_record(record, sf_type)
                crm_id = r["crm_id"]
                if not crm_id:
                    continue

                first_name = r["first_name"]
                last_name = r["last_name"]
                name = f"{first_name} {last_name}".strip()
                email = r["email"]
                phone = r["phone"]
                title = r["title"]
                company = r["company"]
                linkedin_url = r["linkedin_url"]

                # Check for existing lead by crm_id or email
                existing_lead = Lead.objects.filter(
                    workspace=workspace, matched_crm_id=crm_id
                ).first()
                if not existing_lead and email:
                    from apps.integrations.services.crm_sync.upsert import (
                        find_lead_by_workspace_email,
                    )

                    existing_lead = find_lead_by_workspace_email(workspace.id, email)

                if existing_lead:
                    from apps.leads.services.lead_activity_log import (
                        log_contact_sync,
                        snapshot_lead_fields,
                    )

                    before = snapshot_lead_fields(existing_lead)
                    changed = False
                    if name and not existing_lead.display_name:
                        existing_lead.display_name = name
                        existing_lead.first_name = first_name
                        existing_lead.last_name = last_name
                        changed = True
                    if email and not existing_lead.email:
                        existing_lead.email = email
                        changed = True
                    if phone and not existing_lead.phone:
                        existing_lead.phone = phone
                        changed = True
                    if company and not existing_lead.company:
                        existing_lead.company = company
                        changed = True
                    if not existing_lead.matched_crm_id:
                        existing_lead.matched_crm_id = crm_id
                        changed = True
                    if changed:
                        existing_lead.save()
                        log_contact_sync(
                            existing_lead,
                            user=user,
                            source_label="Salesforce",
                            before=before,
                            force=True,
                        )
                        updated_count += 1
                    continue

                # Find or create Person
                person_obj = None
                if email:
                    person_obj = Person.objects.filter(primary_email=email).first()

                if not person_obj:
                    person_obj, _ = get_or_create_person_by_email(
                        email or f"salesforce-{crm_id}@noemail.local",
                        defaults={
                            "full_name": name or first_name,
                            "current_company": company,
                            "current_title": title,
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
                    if title and not person_obj.current_title:
                        person_obj.current_title = title
                        changed_person = True
                    if linkedin_url and not person_obj.linkedin_url:
                        person_obj.linkedin_url = linkedin_url
                        changed_person = True
                    if changed_person:
                        person_obj.save(update_fields=[
                            "full_name", "current_company", "current_title", "linkedin_url", "updated_at"
                        ])

                lead = Lead.objects.create(
                    workspace=workspace,
                    event=event,
                    person=person_obj,
                    first_name=first_name,
                    last_name=last_name,
                    display_name=name or first_name,
                    email=email,
                    phone=phone,
                    company=company,
                    job_title=title,
                    linkedin_url=linkedin_url,
                    source="salesforce",
                    event_channel="salesforce",
                    matched_crm_id=crm_id,
                    captured_by=user,
                    status=get_default_status_slug(event.workspace_id),
                )
                created_count += 1
                try:
                    from apps.leads.models.activity import LeadActivity
                    LeadActivity.objects.create(
                        lead=lead,
                        user=user,
                        action="lead_created",
                        details="Lead synced from Salesforce",
                    )
                except Exception as e:
                    logger.warning("Failed to log Salesforce sync create: %s", e)

            if not has_more:
                break
            offset += CONTACTS_PAGE_SIZE

    return {
        "created": created_count,
        "updated": updated_count,
        "total": created_count + updated_count,
    }


# ---------------------------------------------------------------------------
# Auto-setup: Create Workflow Rules + Outbound Messages via Tooling API
# ---------------------------------------------------------------------------

def auto_setup_outbound_messages(integration, webhook_url: str) -> tuple[bool, list[str]]:
    """
    Automatically create Salesforce Workflow Rules + Outbound Messages for
    Contact and Lead so changes in Salesforce auto-POST to our webhook.
    Called automatically after OAuth connect.
    Returns (success, list_of_errors).
    """
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, [err or "No access token"]

    instance_url = integration.instance_url.rstrip("/")
    tooling_base = f"{instance_url}/services/data/{SALESFORCE_API_VERSION}/tooling"
    headers = _api_headers(access_token)

    # Get integration user's Salesforce username via SOQL (required for OutboundMessage)
    # integrationUser field expects the Salesforce Username (not email, not ID)
    integration_username = ""
    user_sf_id = integration.salesforce_user_id or ""
    if user_sf_id:
        try:
            records, _ = _soql_query(
                integration, access_token,
                f"SELECT Username FROM User WHERE Id = '{user_sf_id}' LIMIT 1"
            )
            if records:
                integration_username = records[0].get("Username", "")
        except Exception:
            pass

    # Fallback: get from /chatter/users/me
    if not integration_username:
        try:
            ui_resp = requests.get(
                f"{instance_url}/services/data/{SALESFORCE_API_VERSION}/chatter/users/me",
                headers=headers,
                timeout=10,
            )
            if ui_resp.status_code == 200:
                integration_username = ui_resp.json().get("username", "")
        except requests.RequestException:
            pass

    if not integration_username:
        return False, ["Could not determine Salesforce integration user username"]

    errors: list[str] = []

    for sf_object in ["Contact", "Lead"]:
        msg_name = f"PanaSpaceSyncMsg{sf_object}"
        rule_name = f"PanaSpaceSync{sf_object}"

        fields = ["Id", "FirstName", "LastName", "Email", "Phone", "Title"]
        if sf_object == "Lead":
            fields.append("Company")

        # 1. Create OutboundMessage
        # NOTE: Do NOT include "object" key — Salesforce's Tooling API serializes
        # JSON→XML internally and rejects "object" as an invalid XML element name.
        # The object is already encoded in the FullName prefix (e.g. "Contact.MsgName").
        om_resp = requests.post(
            f"{tooling_base}/sobjects/WorkflowOutboundMessage",
            headers=headers,
            json={
                "FullName": f"{sf_object}.{msg_name}",
                "Metadata": {
                    "apiVersion": float(SALESFORCE_API_VERSION.lstrip("v")),
                    "description": "pana.space two-way sync",
                    "endpointUrl": webhook_url,
                    "fields": fields,
                    "includeSessionId": False,
                    "integrationUser": integration_username,
                    "name": msg_name,
                    "protected": False,
                },
            },
            timeout=30,
        )
        if om_resp.status_code not in (200, 201):
            if "duplicate" in om_resp.text.lower() or "DUPLICATE_VALUE" in om_resp.text:
                logger.info("Salesforce %s outbound message already exists, skipping", sf_object)
            else:
                errors.append(f"{sf_object} OutboundMessage: {om_resp.text[:200]}")
                continue

        # 2. Create WorkflowRule referencing the outbound message
        # Salesforce requires formula even for onAllChanges — use "true" so it always fires
        rule_resp = requests.post(
            f"{tooling_base}/sobjects/WorkflowRule",
            headers=headers,
            json={
                "FullName": f"{sf_object}.{rule_name}",
                "Metadata": {
                    "active": True,
                    "description": "pana.space auto-sync on every change",
                    "triggerType": "onAllChanges",
                    "formula": "true",
                    "actions": [{"name": msg_name, "type": "OutboundMessage"}],
                },
            },
            timeout=30,
        )
        if rule_resp.status_code not in (200, 201):
            if "duplicate" in rule_resp.text.lower() or "DUPLICATE_VALUE" in rule_resp.text:
                logger.info("Salesforce %s workflow rule already exists, skipping", sf_object)
            else:
                errors.append(f"{sf_object} WorkflowRule: {rule_resp.text[:200]}")

    success = len(errors) == 0
    if success:
        logger.info("Salesforce auto-setup complete for workspace %s", integration.workspace_id)
    else:
        logger.warning("Salesforce auto-setup partial errors: %s", errors)
    return success, errors


# ---------------------------------------------------------------------------
# Two-way sync: App → Salesforce
# ---------------------------------------------------------------------------

def _sf_object_type(crm_id: str) -> str:
    """
    Determine Salesforce object type from ID prefix.
    Contact IDs start with '003', Lead IDs with '00Q'.
    """
    if crm_id.startswith("00Q"):
        return "Lead"
    return "Contact"


_MAX_CUSTOM_FIELD_RETRIES = 3


def _salesforce_payload(lead, sf_type: str, *, creating: bool) -> dict:
    """Standard fields. A new Lead must carry LastName and Company."""
    payload: dict = {}
    if lead.first_name:
        payload["FirstName"] = lead.first_name
    if lead.last_name:
        payload["LastName"] = lead.last_name
    elif creating:
        payload["LastName"] = "Unknown"
    if lead.email:
        payload["Email"] = lead.email
    if lead.phone:
        payload["Phone"] = lead.phone
    if lead.job_title:
        payload["Title"] = lead.job_title
    if sf_type == "Lead":
        if lead.company:
            payload["Company"] = lead.company
        elif creating:
            payload["Company"] = "Unknown"
    return payload


def _send_salesforce_record(method: str, url: str, access_token: str, payload: dict, custom: dict):
    """
    Create (POST) or update (PATCH) one record. A field Salesforce blames in
    its error - a deleted field, a value a restricted picklist refuses - is
    dropped from the event fields and the record sent again, so it never
    costs the standard fields.

    Returns (response, error).
    """
    from apps.integrations.services import salesforce_fields

    custom = dict(custom)
    send = requests.post if method == "POST" else requests.patch
    for _ in range(_MAX_CUSTOM_FIELD_RETRIES + 1):
        try:
            resp = send(url, headers=_api_headers(access_token), json={**payload, **custom}, timeout=15)
        except requests.RequestException as exc:
            return None, str(exc)
        if resp.status_code in (200, 201, 204):
            return resp, None
        rejected = salesforce_fields.rejected_field_names(resp) & set(custom)
        if resp.status_code != 400 or not rejected:
            return None, f"HTTP {resp.status_code}: {resp.text[:300]}"
        logger.warning("Salesforce rejected %s, retrying without it: %s", sorted(rejected), resp.text[:300])
        for name in rejected:
            custom.pop(name, None)
    return None, "Salesforce kept rejecting the record's custom fields"


def _find_salesforce_record_by_email(integration, access_token: str, email: str) -> str:
    """Id of a Contact (preferred) or open Lead with this email, or ''."""
    from apps.integrations.services.salesforce_fields import soql_literal

    literal = soql_literal(email)
    for soql in (
        f"SELECT Id FROM Contact WHERE Email = {literal} ORDER BY LastModifiedDate DESC LIMIT 1",
        f"SELECT Id FROM Lead WHERE Email = {literal} AND IsConverted = false "
        "ORDER BY LastModifiedDate DESC LIMIT 1",
    ):
        records, _ = _soql_query(integration, access_token, soql)
        if records and records[0].get("Id"):
            return str(records[0]["Id"])
    return ""


def push_lead_to_salesforce(integration, lead) -> tuple[bool, str | None]:
    """
    Create or update the Salesforce record for a local lead.

    - Linked to a Salesforce Contact or Lead: update it
    - Not linked: find a Contact, then an open Lead, by email and update it;
      otherwise create a new Salesforce Lead
    Returns (success, error_message).
    """
    from apps.integrations.services import salesforce_fields
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider, record_crm_link

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    base = _api_base(integration)
    # The event fields (crm_fields), provisioned on demand for a connection
    # made before field provisioning existed.
    field_map = salesforce_fields.resolve_field_map(integration, access_token)

    crm_id = get_crm_id_for_provider(lead, "salesforce")
    if not crm_id:
        email = (lead.email or "").strip()
        if not email:
            return False, "Email is required to create a Salesforce lead"
        crm_id = _find_salesforce_record_by_email(integration, access_token, email)
        if crm_id:
            record_crm_link(lead, "salesforce", crm_id)

    if not crm_id:
        resp, create_err = _send_salesforce_record(
            "POST",
            f"{base}/sobjects/Lead",
            access_token,
            _salesforce_payload(lead, "Lead", creating=True),
            salesforce_fields.custom_fields_for_lead(lead, field_map, "Lead"),
        )
        if create_err:
            logger.warning("Salesforce create failed for lead %s: %s", lead.id, create_err)
            return False, create_err
        try:
            new_id = str((resp.json() or {}).get("id") or "")
        except ValueError:
            new_id = ""
        if not new_id:
            return False, "Salesforce create response missing record id"
        record_crm_link(lead, "salesforce", new_id)
        logger.info("Salesforce create OK for lead %s → Lead %s", lead.id, new_id)
        return True, None

    sf_type = _sf_object_type(crm_id)
    payload = _salesforce_payload(lead, sf_type, creating=False)
    custom = salesforce_fields.custom_fields_for_lead(lead, field_map, sf_type)
    if not payload and not custom:
        return False, "Nothing to push"

    _, update_err = _send_salesforce_record(
        "PATCH", f"{base}/sobjects/{sf_type}/{crm_id}", access_token, payload, custom
    )
    if update_err:
        logger.warning("Salesforce push failed for lead %s: %s", lead.id, update_err)
        return False, update_err
    logger.info("Salesforce push OK for lead %s → %s %s", lead.id, sf_type, crm_id)
    record_crm_link(lead, "salesforce", crm_id)
    return True, None


def push_leads_to_salesforce(workspace_id, lead_ids, user=None) -> dict:
    """Push one or more workspace leads to Salesforce (create, link, or update records)."""
    from apps.integrations.services.credential_resolver import resolve_salesforce_auth
    from apps.leads.services.crm_push import bulk_push_leads

    return bulk_push_leads(
        workspace_id,
        lead_ids,
        provider="salesforce",
        resolve_auth=resolve_salesforce_auth,
        push_one=push_lead_to_salesforce,
        user=user,
    )


# ---------------------------------------------------------------------------
# Two-way sync: Salesforce → App (Outbound Message / webhook handler)
# ---------------------------------------------------------------------------

# Thread-local flag for loop prevention (same pattern as Pipedrive)
_outbound_processing = threading.local()


def is_processing_outbound_message() -> bool:
    return bool(getattr(_outbound_processing, "active", False))


# Salesforce Outbound Message SOAP namespace
_SF_NS = "urn:sobject.enterprise.soap.sforce.com"

_SOAP_ACK = """<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <notificationsResponse xmlns="http://soap.sforce.com/2005/09/outbound">
      <Ack>true</Ack>
    </notificationsResponse>
  </soapenv:Body>
</soapenv:Envelope>"""


def extract_outbound_org_ids(xml_body: str) -> set[str]:
    """Return OrganizationId values from a Salesforce Outbound Message SOAP body."""
    try:
        root = ET.fromstring(xml_body)
    except ET.ParseError:
        return set()

    ns = {"out": "http://soap.sforce.com/2005/09/outbound"}
    org_ids: set[str] = set()
    for notification in root.findall(".//out:Notification", ns):
        org_el = notification.find("out:OrganizationId", ns)
        if org_el is not None and org_el.text:
            org_ids.add(org_el.text.strip())
    return org_ids


def verify_salesforce_webhook_org(workspace, xml_body: str) -> bool:
    """
    Ensure SOAP OrganizationId matches the connected Salesforce integration for workspace.
    When no integration or org_id is stored, reject unless DEBUG.
    """
    try:
        from apps.integrations.services.credential_resolver import resolve_salesforce_auth

        integration = resolve_salesforce_auth(workspace.id)
    except Exception:
        integration = None

    org_ids = extract_outbound_org_ids(xml_body)
    if not org_ids:
        logger.warning("Salesforce webhook: no OrganizationId in payload for workspace %s", workspace.id)
        return bool(settings.DEBUG)

    if not integration or not (integration.salesforce_org_id or "").strip():
        if settings.DEBUG:
            logger.warning("Salesforce webhook: no stored org_id; allowing in DEBUG only")
            return True
        return False

    expected = integration.salesforce_org_id.strip()
    if expected in org_ids:
        return True

    logger.warning(
        "Salesforce webhook org mismatch workspace=%s expected=%s got=%s",
        workspace.id,
        expected,
        org_ids,
    )
    return False


def _outbound_record_values(workspace, crm_id: str) -> dict | None:
    """
    What an Outbound Message does not carry, read from the record itself: the
    event fields and the company (a Lead's Company, a Contact's account name).
    A stored event field deleted in Salesforce fails the query, so it is run
    again for the company alone. Returns crm_fields inbound values, or None.
    """
    from apps.integrations.services import crm_fields, salesforce_fields
    from apps.integrations.services.credential_resolver import resolve_salesforce_auth

    integration = resolve_salesforce_auth(workspace.id)
    if integration is None:
        return None
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        logger.warning("Salesforce webhook: no token to read the record: %s", err)
        return None

    field_map = crm_fields.stored_field_map(integration, salesforce_fields.CONFIG_KEY)
    sf_type = _sf_object_type(crm_id)
    names = salesforce_fields.field_names(field_map, sf_type)
    company_field = "Company" if sf_type == "Lead" else "Account.Name"
    literal = salesforce_fields.soql_literal(crm_id)

    for fields in ([company_field, *names], [company_field]) if names else ([company_field],):
        soql = f"SELECT Id, {', '.join(fields)} FROM {sf_type} WHERE Id = {literal} LIMIT 1"
        try:
            resp = requests.get(
                f"{_api_base(integration)}/query/",
                headers=_api_headers(access_token),
                params={"q": soql},
                timeout=15,
            )
            if resp.status_code != 200:
                logger.warning("Salesforce webhook: reading %s %s failed: %s", sf_type, crm_id, resp.text[:300])
                continue
            records = (resp.json() or {}).get("records") or []
        except (requests.RequestException, ValueError) as exc:
            logger.warning("Salesforce webhook: reading %s %s failed: %s", sf_type, crm_id, exc)
            return None
        if not records:
            return None
        record = records[0]
        custom = (
            salesforce_fields.extract_custom_values(record, field_map, sf_type)
            if len(fields) > 1
            else crm_fields.inbound_values()
        )
        if sf_type == "Lead":
            company = record.get("Company") or ""
        else:
            company = (record.get("Account") or {}).get("Name") or ""
        custom[crm_fields.INBOUND_COMPANY] = str(company).strip()
        return custom
    return None


def handle_outbound_message(workspace, xml_body: str) -> tuple[str, dict]:
    """
    Parse a Salesforce Outbound Message SOAP envelope and update local leads.
    Returns (soap_ack_xml, result_dict).

    The message only carries the fields its workflow was set up with, so the
    event fields are read from the record itself.
    """
    from apps.integrations.services import crm_fields

    try:
        root = ET.fromstring(xml_body)
    except ET.ParseError as exc:
        logger.warning("Salesforce webhook: XML parse error: %s", exc)
        return _SOAP_ACK, {"status": "error", "reason": "xml_parse_error"}

    # Find all sObject elements inside Notification elements
    ns = {
        "soapenv": "http://schemas.xmlsoap.org/soap/envelope/",
        "out": "http://soap.sforce.com/2005/09/outbound",
    }
    notifications = root.findall(".//out:Notification", ns)

    updated = 0
    _outbound_processing.active = True
    try:
        for notification in notifications:
            sobject = notification.find("out:sObject", ns)
            if sobject is None:
                continue

            # Extract fields — Salesforce sends them as direct children
            def _field(tag):
                el = sobject.find(f"{{{_SF_NS}}}{tag}")
                return (el.text or "").strip() if el is not None and el.text else ""

            crm_id = _field("Id")
            if not crm_id:
                continue

            leads = crm_fields.leads_for_crm_record(workspace.id, "salesforce", crm_id)
            if not leads.exists():
                logger.info("Salesforce webhook: no lead for contact %s", crm_id)
                continue
            custom = _outbound_record_values(workspace, crm_id)

            first_name = _field("FirstName")
            last_name = _field("LastName")
            email = _field("Email")
            phone = _field("Phone")
            title = _field("Title")
            name = f"{first_name} {last_name}".strip()

            for lead in leads:
                changed = False
                if first_name and lead.first_name != first_name:
                    lead.first_name = first_name
                    changed = True
                if last_name and lead.last_name != last_name:
                    lead.last_name = last_name
                    changed = True
                if name and lead.display_name != name:
                    lead.display_name = name
                    changed = True
                if email and lead.email != email:
                    lead.email = email
                    changed = True
                if phone and lead.phone != phone:
                    lead.phone = phone
                    changed = True
                if title and lead.job_title != title:
                    lead.job_title = title
                    changed = True
                if custom and crm_fields.apply_inbound_values(lead, custom):
                    changed = True
                if changed:
                    lead.save()
                    updated += 1
                    logger.info("Salesforce webhook updated lead %s ← contact %s", lead.id, crm_id)
                    try:
                        from apps.leads.models.activity import LeadActivity
                        LeadActivity.objects.create(
                            lead=lead,
                            action="lead_updated",
                            details="Lead updated from Salesforce",
                        )
                    except Exception as e:
                        logger.warning("Failed to log Salesforce webhook update: %s", e)
    finally:
        _outbound_processing.active = False

    return _SOAP_ACK, {"status": "ok", "updated": updated}
