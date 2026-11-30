"""Per-CRM "push captured leads" switch.

Each connected CRM has its own checkbox (``Connection.config["auto_push_leads"]``).
A lead captured in Pana (form, scan, manual entry, import...) is pushed right
away to every connected CRM whose box is ticked, and to no other.

Leads that came *from* a CRM keep their two-way sync with that CRM whatever the
box says, and are never copied into the other CRMs.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from importlib import import_module

logger = logging.getLogger(__name__)

AUTO_PUSH_CONFIG_KEY = "auto_push_leads"


@dataclass(frozen=True)
class AutoPushProvider:
    key: str
    resolver: str
    push_module: str
    push_fn: str
    # HubSpot and Pipedrive pushed every new lead before this switch existed,
    # so a connection without a saved choice keeps doing that.
    default_enabled: bool
    # Leads imported from this CRM are pushed back to it on change (two-way
    # sync). Attio and Dynamics never did this, and their imports run without
    # an inbound guard, so pushing back would echo every synced contact.
    origin_two_way_sync: bool = True
    # Salesforce and Zoho only sync a lead from their own CRM once it is
    # linked to a CRM record.
    origin_sync_needs_crm_id: bool = False


AUTO_PUSH_PROVIDERS: dict[str, AutoPushProvider] = {
    p.key: p
    for p in (
        AutoPushProvider(
            "hubspot",
            "resolve_hubspot_auth",
            "apps.integrations.services.hubspot_service",
            "push_lead_to_hubspot",
            default_enabled=True,
        ),
        AutoPushProvider(
            "pipedrive",
            "resolve_pipedrive_auth",
            "apps.integrations.services.pipedrive_service",
            "push_lead_to_pipedrive",
            default_enabled=True,
        ),
        AutoPushProvider(
            "salesforce",
            "resolve_salesforce_auth",
            "apps.integrations.services.salesforce_service",
            "push_lead_to_salesforce",
            default_enabled=False,
            origin_sync_needs_crm_id=True,
        ),
        AutoPushProvider(
            "zoho-crm",
            "resolve_zoho_crm_auth",
            "apps.integrations.services.zohocrmservice",
            "push_lead_to_zoho",
            default_enabled=False,
            origin_sync_needs_crm_id=True,
        ),
        AutoPushProvider(
            "attio",
            "resolve_attio_auth",
            "apps.integrations.services.attio_service",
            "push_lead_to_attio",
            default_enabled=False,
            origin_two_way_sync=False,
        ),
        AutoPushProvider(
            "microsoft-dynamics-365",
            "resolve_microsoft_dynamics_365_auth",
            "apps.integrations.services.microsoft_dynamics_365_service",
            "push_lead_to_dynamics",
            default_enabled=False,
            origin_two_way_sync=False,
        ),
    )
}


def is_auto_push_enabled(connection) -> bool:
    """Whether a CRM connection's "push captured leads" box is ticked."""
    provider = AUTO_PUSH_PROVIDERS.get(getattr(connection, "provider_key", ""))
    if provider is None:
        return False
    value = (connection.config or {}).get(AUTO_PUSH_CONFIG_KEY)
    if value is None:
        return provider.default_enabled
    return bool(value)


def set_auto_push_enabled(connection, enabled: bool) -> None:
    config = dict(connection.config or {})
    config[AUTO_PUSH_CONFIG_KEY] = bool(enabled)
    connection.config = config
    connection.save(update_fields=["config", "updated_at"])


def lead_origin_crm(lead) -> str | None:
    """The CRM a lead was imported from, or None for a lead captured in Pana."""
    source = (getattr(lead, "source", "") or "").strip().lower()
    if source in AUTO_PUSH_PROVIDERS:
        return source
    if source == "crm":
        channel = (getattr(lead, "event_channel", "") or "").strip().lower()
        return channel if channel in AUTO_PUSH_PROVIDERS else None
    return None


def crm_inbound_in_progress() -> bool:
    """True while any CRM webhook or contact sync is writing leads.

    Pushing those saves out again would echo CRM data back, or bounce it
    between two CRMs.
    """
    from apps.integrations.services import (
        attio_service,
        hubspot_service,
        microsoft_dynamics_365_service,
        pipedrive_service,
        salesforce_service,
        zohocrmservice,
    )
    from apps.integrations.services.crm_sync.sync_guard import is_syncing_contacts

    return any(
        (
            is_syncing_contacts(),
            hubspot_service.is_processing_webhook(),
            hubspot_service.is_syncing_contacts(),
            pipedrive_service.is_processing_webhook(),
            pipedrive_service.is_syncing_contacts(),
            salesforce_service.is_processing_outbound_message(),
            zohocrmservice.is_processing_webhook(),
            attio_service.is_processing_webhook(),
            microsoft_dynamics_365_service.is_processing_webhook(),
        )
    )


def _resolve(provider: AutoPushProvider, workspace_id):
    from apps.integrations.services import credential_resolver

    return getattr(credential_resolver, provider.resolver)(workspace_id)


def should_push_lead(provider_key: str, lead, connection) -> bool:
    """Decide whether ``lead`` goes to this CRM, inbound guards aside."""
    provider = AUTO_PUSH_PROVIDERS[provider_key]
    origin = lead_origin_crm(lead)
    if origin == provider_key:
        if not provider.origin_two_way_sync:
            return False
        if provider.origin_sync_needs_crm_id:
            from apps.leads.services.crm_push_tracking import get_crm_id_for_provider

            return bool(get_crm_id_for_provider(lead, provider_key))
        return True
    if origin is not None:
        return False
    return is_auto_push_enabled(connection)


def auto_push_lead(provider_key: str, lead) -> None:
    """Push one saved lead to one CRM when that CRM should receive it."""
    from apps.billing.entitlements.olai import olai_feature_allowed

    provider = AUTO_PUSH_PROVIDERS[provider_key]
    if not lead.workspace_id or crm_inbound_in_progress():
        return

    integration = _resolve(provider, lead.workspace_id)
    if not integration:
        return
    connection = getattr(integration, "connection", None)
    if connection is None or not should_push_lead(provider_key, lead, connection):
        return
    # Olai plans below Team keep CRM connections but pause the sync.
    if not olai_feature_allowed(lead.workspace_id, "crm_sync"):
        return

    push_one = getattr(import_module(provider.push_module), provider.push_fn)
    try:
        ok, err = push_one(integration, lead)
    except Exception:
        logger.exception("%s auto-push for lead %s raised", provider_key, lead.id)
        return
    if not ok:
        logger.warning("%s auto-push for lead %s failed: %s", provider_key, lead.id, err)
