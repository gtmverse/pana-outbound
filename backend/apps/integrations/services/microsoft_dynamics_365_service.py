"""
Microsoft Dynamics 365 OAuth and CRM sync service.
"""
import hmac
import logging
import secrets
import threading
import requests
from urllib.parse import urlencode
from django.conf import settings
from django.utils import timezone
from datetime import timedelta

logger = logging.getLogger(__name__)

CONTACTS_PAGE_LIMIT = 100

def get_client_id():
    return getattr(settings, "MICROSOFT_DYNAMICS_365_CLIENT_ID", None)


def get_client_secret():
    return getattr(settings, "MICROSOFT_DYNAMICS_365_CLIENT_SECRET", None)


def generate_auth_url(redirect_uri, state, resource_url, optional_scope=None):
    """Build Microsoft Entra ID OAuth 2.0 authorization URL."""
    client_id = get_client_id()
    if not client_id:
        return None
    
    resource_url = resource_url.strip().rstrip("/")
    if not (resource_url.startswith("https://") or resource_url.startswith("http://")):
        resource_url = f"https://{resource_url}"
    scopes = ["openid", "profile", "offline_access", f"{resource_url}/.default"]
    scope_str = " ".join(scopes)

    params = {
        "client_id": client_id,
        "response_type": "code",
        "redirect_uri": redirect_uri,
        "response_mode": "query",
        "scope": scope_str,
        "state": state,
        "prompt": "select_account",
    }
    return f"https://login.microsoftonline.com/common/oauth2/v2.0/authorize?{urlencode(params)}"


def exchange_code_for_tokens(code, redirect_uri, resource_url):
    """Exchange authorization code for access and refresh tokens."""
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Microsoft Dynamics 365 credentials not configured"

    resource_url = resource_url.strip().rstrip("/")
    if not (resource_url.startswith("https://") or resource_url.startswith("http://")):
        resource_url = f"https://{resource_url}"
    scopes = ["openid", "profile", "offline_access", f"{resource_url}/.default"]

    payload = {
        "grant_type": "authorization_code",
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
        "code": code,
        "scope": " ".join(scopes),
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    try:
        resp = requests.post(
            "https://login.microsoftonline.com/common/oauth2/v2.0/token",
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
            return None, "Microsoft token response missing access_token"
        return data, None
    except Exception as e:
        return None, str(e)


def refresh_tokens(integration):
    """Refresh access token using refresh_token. Updates integration in DB."""
    client_id = get_client_id()
    client_secret = get_client_secret()
    if not client_id or not client_secret:
        return None, "Microsoft Dynamics 365 credentials not configured"
    refresh_token = integration.refresh_token
    if not refresh_token:
        return None, "No refresh token"

    resource_url = getattr(integration, "resource_url", "").strip().rstrip("/")
    scopes = ["openid", "profile", "offline_access", f"{resource_url}/.default"]

    payload = {
        "grant_type": "refresh_token",
        "client_id": client_id,
        "client_secret": client_secret,
        "refresh_token": refresh_token,
        "scope": " ".join(scopes),
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    try:
        resp = requests.post(
            "https://login.microsoftonline.com/common/oauth2/v2.0/token",
            data=payload,
            headers=headers,
            timeout=15,
        )
        if resp.status_code != 200:
            return None, resp.text or f"HTTP {resp.status_code}"
        data = resp.json()
        if "error" in data:
            return None, data.get("error")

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
    """Return a valid access token, refreshing if necessary."""
    if integration.expires_at and timezone.now() + timedelta(minutes=5) < integration.expires_at:
        return integration.access_token, None
    return refresh_tokens(integration)


CONTACT_SELECT = [
    "contactid", "firstname", "lastname", "emailaddress1", "telephone1", "jobtitle", "_parentcustomerid_value",
]
# Asks Dataverse for each lookup's display name, so a contact's company (its
# parent account) comes back as text rather than an id.
ANNOTATIONS_PREFERENCE = 'odata.include-annotations="*"'
_FORMATTED = "@OData.Community.Display.V1.FormattedValue"
_LOOKUP_ENTITY = "@Microsoft.Dynamics.CRM.lookuplogicalname"


def fetch_contacts_page(access_token, resource_url, next_link=None, per_page=CONTACTS_PAGE_LIMIT, extra_fields=()):
    """
    GET /contacts. Returns (results list, next_link str, error).

    `extra_fields` (our event columns) are selected too; when Dynamics refuses
    the query - a stored column deleted in Dynamics - the first page is
    fetched again without them rather than failing the sync. A next_link
    carries the select it was built with.
    """
    if extra_fields and not next_link:
        results, link, err = _fetch_contacts_page(access_token, resource_url, None, per_page, extra_fields)
        if not err:
            return results, link, None
        logger.warning("Dynamics contacts fetch with event columns failed, retrying without: %s", err)
    return _fetch_contacts_page(access_token, resource_url, next_link, per_page, ())


def _fetch_contacts_page(access_token, resource_url, next_link, per_page, extra_fields):
    url = next_link or f"{resource_url}/api/data/v9.2/contacts"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
        "OData-MaxVersion": "4.0",
        "OData-Version": "4.0",
        "Prefer": ANNOTATIONS_PREFERENCE,
    }
    if not next_link:
        headers["Prefer"] = f"odata.maxpagesize={per_page},{ANNOTATIONS_PREFERENCE}"
        url = f"{url}?$select={','.join([*CONTACT_SELECT, *extra_fields])}"

    try:
        resp = requests.get(url, headers=headers, timeout=30)
        if resp.status_code != 200:
            return [], None, f"HTTP {resp.status_code}: {resp.text[:300]}"
        data = resp.json() or {}
        return data.get("value") or [], data.get("@odata.nextLink"), None
    except Exception as e:
        return [], None, str(e)


def _contact_company(contact: dict) -> str:
    """The contact's parent account name; a parent that is a contact is not a company."""
    if contact.get(f"_parentcustomerid_value{_LOOKUP_ENTITY}") not in (None, "account"):
        return ""
    # Lead.company holds 150 characters; an account name can be longer.
    return (contact.get(f"_parentcustomerid_value{_FORMATTED}") or "").strip()[:150]


def contact_properties_to_lead_data(contact: dict) -> dict:
    """Map Dynamics Contact entity attributes to local lead attributes."""
    first_name = contact.get("firstname") or ""
    last_name = contact.get("lastname") or ""
    display_name = f"{first_name} {last_name}".strip() or contact.get("emailaddress1") or "Unknown"

    return {
        "first_name": first_name,
        "last_name": last_name,
        "display_name": display_name,
        "email": contact.get("emailaddress1") or "",
        "phone": contact.get("telephone1") or "",
        "company": _contact_company(contact),
        "job_title": contact.get("jobtitle") or "",
        "country": "",
        "city": "",
        "website": "",
    }


def build_dynamics_lead_create_kwargs(raw, event, user, person, dynamics_id, email) -> dict:
    return {
        "workspace": event.workspace,
        "workspace_assignment_source": "explicit",
        "event": event,
        "person": person,
        "event_name": event.name,
        "event_date": event.start_date,
        "event_channel": "microsoft-dynamics-365",
        "source": "crm",
        "captured_by": user,
        "first_name": raw.get("first_name") or "Unknown",
        "last_name": raw.get("last_name", ""),
        "display_name": raw.get("display_name", ""),
        "email": email,
        "company": raw.get("company", ""),
        "job_title": raw.get("job_title", ""),
        "phone": raw.get("phone", ""),
        "country": raw.get("country", ""),
        "city": raw.get("city", ""),
        "website": raw.get("website", "") or "",
        "matched_crm_id": dynamics_id,
        "raw_payload": {"dynamics_sync": True, "dynamics_id": dynamics_id},
    }


def find_existing_dynamics_lead(workspace_id, dynamics_id, email=None):
    from apps.leads.models import Lead
    if dynamics_id:
        lead = Lead.objects.filter(workspace_id=workspace_id, matched_crm_id=dynamics_id).first()
        if lead:
            return lead
    if email:
        return Lead.objects.filter(workspace_id=workspace_id, email=email).first()
    return None


def apply_dynamics_contact_to_lead(lead, raw, event, user, dynamics_id):
    from apps.leads.services.lead_activity_log import log_contact_sync, snapshot_lead_fields

    before = snapshot_lead_fields(lead)
    changed = False
    if raw.get("first_name") and raw["first_name"] != lead.first_name:
        lead.first_name = raw["first_name"]
        changed = True
    if raw.get("last_name") and raw["last_name"] != lead.last_name:
        lead.last_name = raw["last_name"]
        changed = True
    if changed:
        lead.display_name = f"{lead.first_name} {lead.last_name}".strip()
    if raw.get("email") and raw["email"] != lead.email:
        lead.email = raw["email"]
        changed = True
    if raw.get("phone") and raw["phone"] != lead.phone:
        lead.phone = raw["phone"]
        changed = True
    if raw.get("job_title") and raw["job_title"] != lead.job_title:
        lead.job_title = raw["job_title"]
        changed = True
    if raw.get("company") and raw["company"] != lead.company:
        lead.company = raw["company"]
        changed = True

    if lead.matched_crm_id != dynamics_id:
        lead.matched_crm_id = dynamics_id
        changed = True
    if lead.event_channel != "microsoft-dynamics-365":
        lead.event_channel = "microsoft-dynamics-365"
        changed = True

    if changed:
        lead.save()
        log_contact_sync(
            lead,
            user=user,
            source_label="Microsoft Dynamics",
            before=before,
            force=True,
        )


def sync_contacts_to_leads(workspace_id, event_id, user, limit_param=None):
    """Fetch Microsoft Dynamics 365 contacts and sync them to local Leads."""
    from apps.integrations.services.credential_resolver import resolve_microsoft_dynamics_365_auth
    from apps.events.models import Event
    from apps.leads.models import Lead, Person
    from apps.leads.services.person_merge import get_or_create_person_by_email

    result = {"created": 0, "updated": 0, "skipped": 0, "errors": []}

    integration = resolve_microsoft_dynamics_365_auth(workspace_id)
    if integration is None:
        result["errors"].append("Microsoft Dynamics 365 is not connected for this workspace.")
        return result

    try:
        event = Event.objects.get(id=event_id, workspace_id=workspace_id)
    except Event.DoesNotExist:
        result["errors"].append("Event not found.")
        return result

    access_token, err = get_valid_access_token(integration)
    if err:
        result["errors"].append(f"Microsoft Dynamics 365 token error: {err}")
        return result

    from apps.integrations.services import crm_fields, dynamics_fields
    from apps.integrations.services.crm_sync.sync_guard import crm_sync_guard

    resource_url = getattr(integration, "resource_url", "").strip().rstrip("/")
    field_map = crm_fields.stored_field_map(integration, dynamics_fields.CONFIG_KEY)
    extra_fields = dynamics_fields.field_names(field_map)
    next_link = None
    total_processed = 0

    try:
        limit_val = int(limit_param) if limit_param is not None else None
    except (ValueError, TypeError):
        limit_val = None

    while True:
        per_page = 100
        if limit_val is not None:
            remaining = limit_val - total_processed
            if remaining <= 0:
                break
            per_page = min(100, remaining)

        results, next_link, err = fetch_contacts_page(
            access_token, resource_url, next_link=next_link, per_page=per_page, extra_fields=extra_fields
        )
        if err:
            result["errors"].append(err)
            break
        if not results:
            break

        if limit_val is not None:
            remaining = limit_val - total_processed
            if remaining <= 0:
                break
            results = results[:remaining]

        for contact in results:
            dynamics_id = str(contact.get("contactid") or "")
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

            # The guard keeps the leads this sync saves from being pushed back.
            with crm_sync_guard():
                existing = find_existing_dynamics_lead(workspace_id, dynamics_id, email=email)
                if existing:
                    apply_dynamics_contact_to_lead(existing, raw, event, user, dynamics_id)
                    lead = existing
                    result["updated"] += 1
                else:
                    lead = Lead.objects.create(
                        **build_dynamics_lead_create_kwargs(
                            raw, event, user, person, dynamics_id, email
                        )
                    )
                    result["created"] += 1

                if field_map:
                    try:
                        crm_fields.save_inbound_values(
                            lead, dynamics_fields.extract_custom_values(contact, field_map)
                        )
                    except Exception as exc:
                        logger.exception("Could not apply Dynamics event fields to lead %s", lead.id)
                        result["errors"].append(f"lead {lead.id}: {str(exc)[:200]}")

            total_processed += 1

        if not next_link:
            break

    return result


_webhook_processing = threading.local()


def is_processing_webhook() -> bool:
    return bool(getattr(_webhook_processing, "active", False))


def _dynamics_headers(access_token: str, *, write: bool = False) -> dict:
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
        "OData-MaxVersion": "4.0",
        "OData-Version": "4.0",
    }
    if write:
        headers["Content-Type"] = "application/json"
    return headers


def _odata_literal(value: str) -> str:
    """A string for an OData $filter, with single quotes doubled."""
    return "'" + (value or "").replace("'", "''") + "'"


def _find_or_create_account_id(resource_url: str, access_token: str, company: str) -> tuple[str | None, str | None]:
    """The Dynamics account named `company`, created when there is none."""
    api = f"{resource_url}/api/data/v9.2/accounts"
    try:
        resp = requests.get(
            api,
            params={"$select": "accountid", "$filter": f"name eq {_odata_literal(company)}", "$top": "1"},
            headers=_dynamics_headers(access_token),
            timeout=15,
        )
        if resp.status_code == 200:
            rows = (resp.json() or {}).get("value") or []
            if rows and rows[0].get("accountid"):
                return str(rows[0]["accountid"]), None
        create = requests.post(
            api,
            json={"name": company[:160]},
            headers={**_dynamics_headers(access_token, write=True), "Prefer": "return=representation"},
            timeout=15,
        )
        if create.status_code in (200, 201):
            account_id = (create.json() or {}).get("accountid")
            if account_id:
                return str(account_id), None
        return None, f"HTTP {create.status_code}: {create.text[:300]}"
    except (requests.RequestException, ValueError) as exc:
        return None, str(exc)


def _send_dynamics_contact(method: str, url: str, access_token: str, fields: dict, custom: dict):
    """
    Create (POST) or update (PATCH) one contact. When Dynamics rejects the
    record and event fields were included, it is sent again with the standard
    fields only, so a column changed in Dynamics never costs the rest.

    Returns (response, error).
    """
    headers = _dynamics_headers(access_token, write=True)
    if method == "POST":
        headers["Prefer"] = "return=representation"
    send = requests.post if method == "POST" else requests.patch
    try:
        resp = send(url, headers=headers, json={**fields, **custom}, timeout=15)
        if resp.status_code == 400 and custom:
            logger.warning("Dynamics rejected custom columns, retrying without them: %s", resp.text[:300])
            resp = send(url, headers=headers, json=fields, timeout=15)
    except requests.RequestException as exc:
        return None, str(exc)
    if resp.status_code in (200, 201, 204):
        return resp, None
    return None, f"HTTP {resp.status_code}: {resp.text[:300]}"


def push_lead_to_dynamics(integration, lead) -> tuple[bool, str | None]:
    """Push local lead changes back to Microsoft Dynamics 365 Contact."""
    from apps.integrations.services import dynamics_fields
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider, record_crm_link

    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    resource_url = getattr(integration, "resource_url", "").strip().rstrip("/")
    crm_id = get_crm_id_for_provider(lead, "microsoft-dynamics-365")

    fields: dict = {}
    if lead.first_name:
        fields["firstname"] = lead.first_name
    if lead.last_name:
        fields["lastname"] = lead.last_name
    else:
        fields["lastname"] = "Unknown"
    if lead.email:
        fields["emailaddress1"] = lead.email
    if lead.phone:
        fields["telephone1"] = lead.phone
    if lead.job_title:
        fields["jobtitle"] = lead.job_title

    # A contact's company is its parent account.
    company = (lead.company or "").strip()
    if company:
        account_id, account_err = _find_or_create_account_id(resource_url, access_token, company)
        if account_id:
            fields["parentcustomerid_account@odata.bind"] = f"/accounts({account_id})"
        else:
            logger.warning("Dynamics account lookup failed for lead %s: %s", lead.id, account_err)

    # The event fields (crm_fields), provisioned on demand for a connection
    # made before field provisioning existed.
    custom = dynamics_fields.custom_fields_for_lead(
        lead, dynamics_fields.resolve_field_map(integration, access_token)
    )

    # Search by email if we don't have a contact ID
    if not crm_id:
        email = (lead.email or "").strip()
        if not email:
            return False, "Email is required to search or create a Dynamics contact"

        try:
            search_resp = requests.get(
                f"{resource_url}/api/data/v9.2/contacts",
                params={"$filter": f"emailaddress1 eq {_odata_literal(email)}"},
                headers=_dynamics_headers(access_token),
                timeout=15,
            )
            if search_resp.status_code == 200:
                body = search_resp.json() or {}
                records = body.get("value") or []
                if records:
                    crm_id = str(records[0].get("contactid") or "")
                    if crm_id:
                        record_crm_link(lead, "microsoft-dynamics-365", crm_id)
            elif search_resp.status_code not in (204, 404):
                return False, f"Search failed with HTTP {search_resp.status_code}"
        except requests.RequestException as exc:
            return False, f"Search error: {exc}"

    # Create new contact
    if not crm_id:
        resp, create_err = _send_dynamics_contact(
            "POST", f"{resource_url}/api/data/v9.2/contacts", access_token, fields, custom
        )
        if create_err:
            return False, create_err
        try:
            new_id = str((resp.json() or {}).get("contactid") or "")
        except ValueError:
            new_id = ""
        if not new_id:
            return False, "Dynamics create response missing contact id"
        record_crm_link(lead, "microsoft-dynamics-365", new_id)
        logger.info("Dynamics 365 create OK for lead %s → contact %s", lead.id, new_id)
        return True, None

    # Update existing contact
    _, update_err = _send_dynamics_contact(
        "PATCH", f"{resource_url}/api/data/v9.2/contacts({crm_id})", access_token, fields, custom
    )
    if update_err:
        logger.warning("Dynamics 365 push failed for lead %s: %s", lead.id, update_err)
        return False, update_err
    logger.info("Dynamics 365 update OK for lead %s → contact %s", lead.id, crm_id)
    record_crm_link(lead, "microsoft-dynamics-365", crm_id)
    return True, None


def push_leads_to_microsoft_dynamics_365(workspace_id, lead_ids, user=None) -> dict:
    """Push multiple leads to Microsoft Dynamics 365."""
    from apps.integrations.services.credential_resolver import resolve_microsoft_dynamics_365_auth
    from apps.leads.services.crm_push import bulk_push_leads

    return bulk_push_leads(
        workspace_id,
        lead_ids,
        provider="microsoft-dynamics-365",
        resolve_auth=resolve_microsoft_dynamics_365_auth,
        push_one=push_lead_to_dynamics,
        user=user,
    )


# ---------------------------------------------------------------------------
# Two-way sync: Dynamics 365 -> App (Dataverse webhook)
# ---------------------------------------------------------------------------
#
# Dataverse calls a registered webhook service endpoint after a contact is
# created or updated (an asynchronous post-operation step). The endpoint is
# registered with a WebhookKey, which Dataverse sends back as ?code=<key> on
# every call, so a request is trusted only when that key matches the one
# stored on the connection.

WEBHOOK_SECRET_KEY = "webhook_secret"
WEBHOOK_MESSAGES = ("Create", "Update")
# serviceendpoint: contract 8 = Webhook, authtype 5 = WebhookKey, messageformat 2 = JSON.
_CONTRACT_WEBHOOK = 8
_AUTH_WEBHOOK_KEY = 5
_MESSAGE_FORMAT_JSON = 2
# sdkmessageprocessingstep: asynchronous, post-operation.
_STEP_MODE_ASYNC = 1
_STEP_STAGE_POST_OPERATION = 40


def _connection_of(integration):
    return getattr(integration, "connection", integration)


def webhook_secret(connection) -> str:
    return str((connection.credentials or {}).get(WEBHOOK_SECRET_KEY) or "")


def _ensure_webhook_secret(connection) -> str:
    secret = webhook_secret(connection)
    if secret:
        return secret
    secret = secrets.token_urlsafe(32)
    credentials = dict(connection.credentials or {})
    credentials[WEBHOOK_SECRET_KEY] = secret
    connection.credentials = credentials
    connection.save(update_fields=["credentials", "updated_at"])
    return secret


def verify_dynamics_webhook_request(request, connection=None) -> bool:
    """True when the request's ?code= matches the connection's webhook key."""
    if connection is None:
        return False
    expected = webhook_secret(connection)
    supplied = str(request.GET.get("code") or "")
    return bool(expected) and hmac.compare_digest(supplied, expected)


def _webhook_endpoint_name(workspace_id) -> str:
    return f"Pana Outbound contact sync {workspace_id}"


def _get_rows(api: str, access_token: str, path: str, params: dict) -> tuple[list, str | None]:
    try:
        resp = requests.get(f"{api}/{path}", headers=_dynamics_headers(access_token), params=params, timeout=30)
    except requests.RequestException as exc:
        return [], str(exc)
    if resp.status_code != 200:
        return [], f"HTTP {resp.status_code}: {resp.text[:300]}"
    try:
        return (resp.json() or {}).get("value") or [], None
    except ValueError:
        return [], "Dynamics returned an unreadable response"


def _ensure_service_endpoint(api: str, access_token: str, name: str, webhook_url: str, secret: str):
    """The webhook service endpoint's id, created or brought up to date. Returns (id, error)."""
    rows, err = _get_rows(
        api,
        access_token,
        "serviceendpoints",
        {"$select": "serviceendpointid,url", "$filter": f"name eq {_odata_literal(name)}"},
    )
    if err:
        return None, f"Reading service endpoints: {err}"
    body = {
        "name": name,
        "description": "Sends contact changes to Pana Outbound.",
        "url": webhook_url,
        "contract": _CONTRACT_WEBHOOK,
        "authtype": _AUTH_WEBHOOK_KEY,
        "authvalue": secret,
        "messageformat": _MESSAGE_FORMAT_JSON,
    }
    try:
        if rows:
            endpoint_id = rows[0]["serviceendpointid"]
            resp = requests.patch(
                f"{api}/serviceendpoints({endpoint_id})",
                headers=_dynamics_headers(access_token, write=True),
                json=body,
                timeout=30,
            )
            if resp.status_code not in (200, 204):
                return None, f"Updating service endpoint: HTTP {resp.status_code}: {resp.text[:300]}"
            return endpoint_id, None
        resp = requests.post(
            f"{api}/serviceendpoints",
            headers={**_dynamics_headers(access_token, write=True), "Prefer": "return=representation"},
            json=body,
            timeout=30,
        )
        if resp.status_code not in (200, 201):
            return None, f"Creating service endpoint: HTTP {resp.status_code}: {resp.text[:300]}"
        endpoint_id = (resp.json() or {}).get("serviceendpointid")
        return (endpoint_id, None) if endpoint_id else (None, "Service endpoint create returned no id")
    except (requests.RequestException, ValueError) as exc:
        return None, str(exc)


def _ensure_contact_steps(api: str, access_token: str, endpoint_id: str) -> list[str]:
    """Register the Create / Update steps for contacts on the endpoint. Returns errors."""
    errors: list[str] = []
    existing, err = _get_rows(
        api,
        access_token,
        "sdkmessageprocessingsteps",
        {"$select": "_sdkmessageid_value", "$filter": f"_eventhandler_value eq {endpoint_id}"},
    )
    if err:
        return [f"Reading registered steps: {err}"]
    registered = {row.get("_sdkmessageid_value") for row in existing}

    for message in WEBHOOK_MESSAGES:
        messages, err = _get_rows(
            api,
            access_token,
            "sdkmessages",
            {"$select": "sdkmessageid", "$filter": f"name eq {_odata_literal(message)}"},
        )
        if err or not messages:
            errors.append(f"{message} message: {err or 'not found'}")
            continue
        message_id = messages[0]["sdkmessageid"]
        if message_id in registered:
            continue
        filters, err = _get_rows(
            api,
            access_token,
            "sdkmessagefilters",
            {
                "$select": "sdkmessagefilterid",
                "$filter": f"primaryobjecttypecode eq 'contact' and _sdkmessageid_value eq {message_id}",
            },
        )
        if err or not filters:
            errors.append(f"{message} contact filter: {err or 'not found'}")
            continue
        try:
            resp = requests.post(
                f"{api}/sdkmessageprocessingsteps",
                headers=_dynamics_headers(access_token, write=True),
                json={
                    "name": f"Pana Outbound: contact {message}",
                    "description": "Sends contact changes to Pana Outbound.",
                    "mode": _STEP_MODE_ASYNC,
                    "rank": 1,
                    "stage": _STEP_STAGE_POST_OPERATION,
                    "supporteddeployment": 0,
                    "asyncautodelete": True,
                    "sdkmessageid@odata.bind": f"/sdkmessages({message_id})",
                    "sdkmessagefilterid@odata.bind": f"/sdkmessagefilters({filters[0]['sdkmessagefilterid']})",
                    "eventhandler_serviceendpoint@odata.bind": f"/serviceendpoints({endpoint_id})",
                },
                timeout=30,
            )
        except requests.RequestException as exc:
            errors.append(f"{message} step: {exc}")
            continue
        if resp.status_code not in (200, 201, 204):
            errors.append(f"{message} step: HTTP {resp.status_code}: {resp.text[:300]}")
    return errors


def register_webhook(integration, webhook_url: str) -> tuple[bool, str | None]:
    """
    Register a Dataverse webhook that calls `webhook_url` whenever a contact is
    created or updated. Safe to call again: the endpoint is matched by name
    and updated, and steps already registered are left alone.

    Needs a Dynamics user allowed to register plug-in steps (System
    Administrator or System Customizer).
    """
    if not webhook_url.startswith("https://"):
        return False, "Dynamics 365 webhooks need a public https URL (set API_BASE_URL)"
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return False, err or "Could not get access token"

    connection = _connection_of(integration)
    secret = _ensure_webhook_secret(connection)
    resource_url = getattr(integration, "resource_url", "").strip().rstrip("/")
    api = f"{resource_url}/api/data/v9.2"

    endpoint_id, err = _ensure_service_endpoint(
        api, access_token, _webhook_endpoint_name(connection.workspace_id), webhook_url, secret
    )
    if err:
        return False, err
    errors = _ensure_contact_steps(api, access_token, endpoint_id)
    if errors:
        return False, "; ".join(errors)

    config = dict(connection.config or {})
    config["auto_sync_configured"] = True
    config["webhook_service_endpoint_id"] = endpoint_id
    connection.config = config
    connection.save(update_fields=["config", "updated_at"])
    return True, None


def _fetch_contact(resource_url: str, access_token: str, contact_id: str, extra_fields) -> dict | None:
    """One contact with the standard and event columns (event columns dropped if refused)."""
    for fields in ([*CONTACT_SELECT, *extra_fields], CONTACT_SELECT) if extra_fields else (CONTACT_SELECT,):
        try:
            resp = requests.get(
                f"{resource_url}/api/data/v9.2/contacts({contact_id})",
                headers={**_dynamics_headers(access_token), "Prefer": ANNOTATIONS_PREFERENCE},
                params={"$select": ",".join(fields)},
                timeout=15,
            )
        except requests.RequestException as exc:
            logger.warning("Dynamics webhook: could not read contact %s: %s", contact_id, exc)
            return None
        if resp.status_code == 200:
            try:
                return resp.json() or {}
            except ValueError:
                return None
        logger.warning("Dynamics webhook: reading contact %s returned HTTP %s", contact_id, resp.status_code)
    return None


def handle_contact_event(connection, payload: dict):
    """
    Process one Dataverse webhook call. `payload` is {"context": the
    RemoteExecutionContext Dataverse posted, "code": the request's ?code=}
    (see MicrosoftDynamics365Connector.parse_webhook_payload).
    """
    from rest_framework.response import Response

    supplied = str((payload or {}).get("code") or "")
    expected = webhook_secret(connection)
    if not expected or not hmac.compare_digest(supplied, expected):
        logger.warning("Dynamics webhook for workspace %s rejected: bad key", connection.workspace_id)
        return Response({"error": "Unauthorized"}, status=401)
    return handle_contact_webhook(connection.workspace, (payload or {}).get("context") or {})


def handle_contact_webhook(workspace, context: dict) -> dict:
    """
    Apply a created / updated Dataverse contact to the leads linked to it:
    standard fields and event fields alike.
    """
    from apps.integrations.services import crm_fields, dynamics_fields
    from apps.integrations.services.credential_resolver import resolve_microsoft_dynamics_365_auth

    if (context.get("PrimaryEntityName") or "").lower() != "contact":
        return {"status": "ignored", "reason": "not_a_contact"}
    if context.get("MessageName") not in WEBHOOK_MESSAGES:
        return {"status": "ignored", "reason": "unhandled_message"}
    contact_id = str(context.get("PrimaryEntityId") or "").strip()
    if not contact_id:
        return {"status": "ignored", "reason": "no_contact_id"}

    leads = crm_fields.leads_for_crm_record(workspace.id, "microsoft-dynamics-365", contact_id)
    if not leads.exists():
        return {"status": "ok", "updated": 0}

    integration = resolve_microsoft_dynamics_365_auth(workspace.id)
    if integration is None:
        return {"status": "error", "message": "Microsoft Dynamics 365 not connected"}
    access_token, err = get_valid_access_token(integration)
    if err or not access_token:
        return {"status": "error", "message": err or "No access token"}

    field_map = crm_fields.stored_field_map(integration, dynamics_fields.CONFIG_KEY)
    resource_url = getattr(integration, "resource_url", "").strip().rstrip("/")
    contact = _fetch_contact(resource_url, access_token, contact_id, dynamics_fields.field_names(field_map))
    if contact is None:
        return {"status": "error", "message": "Could not read the contact"}

    raw = contact_properties_to_lead_data(contact)
    custom = dynamics_fields.extract_custom_values(contact, field_map) if field_map else None

    updated = 0
    _webhook_processing.active = True
    try:
        for lead in leads:
            changed = False
            for attr in ("first_name", "last_name", "email", "phone", "job_title", "company"):
                value = raw.get(attr)
                if value and getattr(lead, attr) != value:
                    setattr(lead, attr, value)
                    changed = True
            if changed:
                lead.display_name = f"{lead.first_name} {lead.last_name}".strip() or lead.display_name
            if custom and crm_fields.apply_inbound_values(lead, custom):
                changed = True
            if changed:
                lead.save()
                updated += 1
                logger.info("Dynamics webhook updated lead %s ← contact %s", lead.id, contact_id)
    finally:
        _webhook_processing.active = False
    return {"status": "ok", "updated": updated}


def get_contact_stats(integration) -> tuple[dict | None, str | None]:
    """Get total Dynamics contact count and count of those with emails."""
    access_token, err = get_valid_access_token(integration)
    if err:
        return None, err

    resource_url = getattr(integration, "resource_url", "").strip().rstrip("/")
    total_contacts = 0
    has_email_contacts = 0
    next_link = None
    limit = 500
    try:
        while total_contacts < limit:
            results, next_link, err = fetch_contacts_page(
                access_token, resource_url, next_link=next_link, per_page=100
            )
            if err:
                return None, err
            if not results:
                break
            
            total_contacts += len(results)
            for contact in results:
                email = (contact.get("emailaddress1") or "").strip()
                if email:
                    has_email_contacts += 1
            
            if not next_link:
                break
                
        return {
            "total_contacts": total_contacts,
            "has_email_contacts": has_email_contacts,
        }, None
    except Exception as e:
        return None, str(e)
