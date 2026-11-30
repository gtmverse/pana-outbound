"""Outlook mailbox connector — creates MailboxConnection on OAuth complete."""

from __future__ import annotations

from apps.email_campaigns.services.mailbox_oauth import (
    complete_mailbox_oauth,
    start_mailbox_oauth,
)
from apps.integrations.providers.base import BaseConnector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry


class OutlookMailboxConnector(BaseConnector):
    oauth_provider_name = 'outlook-mailbox'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('outlook-mailbox')

    def start_connect(self, workspace, user, *, redirect_uri: str, app_domain=None, request=None):
        return start_mailbox_oauth(
            workspace,
            user,
            'outlook',
            redirect_uri=redirect_uri,
            app_domain=app_domain,
        )

    def complete_connect(self, workspace, user, *, code: str, state: str, redirect_uri=None):
        return complete_mailbox_oauth(
            workspace,
            user,
            'outlook',
            code=code,
            state=state,
            redirect_uri=redirect_uri,
        )
