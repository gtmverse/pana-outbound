"""Load provider connector classes registered for Phase 4 migration."""

from __future__ import annotations

import importlib
from functools import lru_cache
from typing import Type

from apps.integrations.providers.base import BaseConnector

# provider manifest key -> module path for Connector class
CONNECTOR_CLASS_PATHS: dict[str, str] = {
    'knowlarity': 'apps.integrations.providers.knowlarity.provider.KnowlarityConnector',
    'chili-piper': 'apps.integrations.providers.chili_piper.provider.ChiliPiperConnector',
    'google-calendar': 'apps.integrations.providers.google_calendar.provider.GoogleCalendarConnector',
    'pipedrive': 'apps.integrations.providers.pipedrive.provider.PipedriveConnector',
    'hubspot': 'apps.integrations.providers.hubspot.provider.HubSpotConnector',
    'attio': 'apps.integrations.providers.attio.provider.AttioConnector',
    'salesforce': 'apps.integrations.providers.salesforce.provider.SalesforceConnector',
    'calendly': 'apps.integrations.providers.calendly.provider.CalendlyConnector',
    'gmail-mailbox': 'apps.integrations.providers.gmail_mailbox.provider.GmailMailboxConnector',
    'outlook-mailbox': 'apps.integrations.providers.outlook_mailbox.provider.OutlookMailboxConnector',
    'slack': 'apps.integrations.providers.slack.provider.SlackConnector',
    'zoho-crm': 'apps.integrations.providers.zoho_crm.provider.ZohoCrmConnector',
    'microsoft-dynamics-365': 'apps.integrations.providers.microsoft_dynamics_365.provider.MicrosoftDynamics365Connector',
    'teams': 'apps.integrations.providers.teams.provider.TeamsConnector',
    'microsoft-calendar': 'apps.integrations.providers.Microsoft_Calendar.provider.MicrosoftCalendarConnector',
}


def _folder_for_key(provider_key: str) -> str:
    return provider_key.replace('-', '_')


@lru_cache(maxsize=None)
def _import_connector_class(provider_key: str) -> Type[BaseConnector] | None:
    class_path = CONNECTOR_CLASS_PATHS.get(provider_key)
    if not class_path:
        return None
    module_path, class_name = class_path.rsplit('.', 1)
    module = importlib.import_module(module_path)
    return getattr(module, class_name)


def get_connector(provider_key: str) -> BaseConnector | None:
    cls = _import_connector_class(provider_key)
    if cls is None:
        return None
    return cls()


def has_native_connector(provider_key: str) -> bool:
    return provider_key in CONNECTOR_CLASS_PATHS
