"""Register CRM sync adapters by provider key."""

from __future__ import annotations

from apps.integrations.services.crm_sync.adapter import CrmSyncAdapter
from apps.integrations.services.crm_sync.adapters.hubspot import HubSpotCrmSyncAdapter
from apps.integrations.services.crm_sync.adapters.pipedrive import PipedriveCrmSyncAdapter
from apps.integrations.services.crm_sync.adapters.salesforce import SalesforceCrmSyncAdapter

_ADAPTERS: dict[str, CrmSyncAdapter] = {
    'hubspot': HubSpotCrmSyncAdapter(),
    'pipedrive': PipedriveCrmSyncAdapter(),
    'salesforce': SalesforceCrmSyncAdapter(),
}


def get_crm_sync_adapter(provider_key: str) -> CrmSyncAdapter | None:
    return _ADAPTERS.get(provider_key)


def supports_crm_contact_sync(provider_key: str) -> bool:
    return provider_key in _ADAPTERS
