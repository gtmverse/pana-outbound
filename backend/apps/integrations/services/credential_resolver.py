"""Resolve integration credentials from Connection rows."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from django.utils import timezone

from apps.integrations.models import (
    AuthType,
    Connection,
    ConnectionStatus,
)
from apps.integrations.models.connection import ConnectionCardinality


def is_per_user_provider(provider_key: str) -> bool:
    """True when the provider's manifest scopes connections to the connecting user."""
    from apps.integrations.providers.registry import get_registry

    definition = get_registry().get(provider_key)
    return bool(definition and definition.cardinality == ConnectionCardinality.ONE_PER_USER)


def per_user_provider_keys() -> list[str]:
    from apps.integrations.providers.registry import get_registry

    return [
        d.key
        for d in get_registry().list_all()
        if d.cardinality == ConnectionCardinality.ONE_PER_USER
    ]


def get_active_connection(
    workspace_id,
    provider_key: str,
    *,
    user=None,
    external_account_id: str | None = None,
) -> Connection | None:
    qs = Connection.objects.filter(
        workspace_id=workspace_id,
        provider_key=provider_key,
        status=ConnectionStatus.CONNECTED,
    )
    if external_account_id is not None:
        qs = qs.filter(external_account_id=external_account_id)
    if user is not None:
        per_user = qs.filter(created_by=user).first()
        if per_user:
            return per_user
        # Individual integrations (e.g. Google/Microsoft Calendar) must never
        # resolve to another member's account.
        if is_per_user_provider(provider_key):
            return None
    if external_account_id is None:
        return qs.order_by('-updated_at').first()
    return qs.first()


class ConnectionOAuthAdapter:
    """Duck-types legacy OAuth integration models for token refresh helpers."""

    encrypt_on_assign = False

    def __init__(self, connection: Connection):
        self._connection = connection
        self.id = connection.id
        self.workspace = connection.workspace
        self.workspace_id = connection.workspace_id
        self.user = connection.created_by
        self.connection = connection

    def refresh_from_db(self) -> None:
        self._connection.refresh_from_db()

    @property
    def access_token(self) -> str:
        return (self._connection.credentials or {}).get('access_token', '')

    @property
    def refresh_token(self) -> str:
        return (self._connection.credentials or {}).get('refresh_token', '')

    @property
    def expires_at(self):
        return self._connection.expires_at

    @expires_at.setter
    def expires_at(self, value) -> None:
        self._connection.expires_at = value

    @property
    def access_token_encrypted(self) -> str:
        return self.access_token

    @access_token_encrypted.setter
    def access_token_encrypted(self, value: str) -> None:
        creds = dict(self._connection.credentials or {})
        creds['access_token'] = value or ''
        self._connection.credentials = creds

    @property
    def refresh_token_encrypted(self) -> str:
        return self.refresh_token

    @refresh_token_encrypted.setter
    def refresh_token_encrypted(self, value: str) -> None:
        creds = dict(self._connection.credentials or {})
        creds['refresh_token'] = value or ''
        self._connection.credentials = creds

    def encrypt_token(self, token: str) -> str:
        return token or ''

    def save(self, update_fields=None) -> None:
        fields = None
        if update_fields:
            mapped: set[str] = set()
            for name in update_fields:
                if name in ('access_token_encrypted', 'refresh_token_encrypted'):
                    mapped.add('credentials')
                elif name in ('expires_at', 'updated_at', 'last_error'):
                    mapped.add(name)
            fields = list(mapped) or None
        self._connection.save(update_fields=fields)


class PipedriveOAuthAdapter(ConnectionOAuthAdapter):
    @property
    def pipedrive_company_domain(self) -> str:
        config = self._connection.config or {}
        return config.get('pipedrive_company_domain') or config.get('company_domain') or ''

    @property
    def raw_payload(self) -> dict:
        config = self._connection.config or {}
        api_domain = config.get('pipedrive_api_domain') or config.get('api_domain')
        if not api_domain:
            company = self.pipedrive_company_domain.strip()
            if company:
                api_domain = f'{company}.pipedrive.com'
        return {'api_domain': api_domain} if api_domain else {}

    @property
    def webhook_secret(self) -> str:
        return (self._connection.credentials or {}).get('webhook_secret', '')

    @webhook_secret.setter
    def webhook_secret(self, value: str) -> None:
        creds = dict(self._connection.credentials or {})
        creds['webhook_secret'] = value or ''
        self._connection.credentials = creds


class SalesforceOAuthAdapter(ConnectionOAuthAdapter):
    @property
    def oauth_client_id(self) -> str:
        return (self._connection.credentials or {}).get('oauth_client_id', '')

    @property
    def oauth_client_secret(self) -> str:
        return (self._connection.credentials or {}).get('oauth_client_secret', '')

    @property
    def instance_url(self) -> str:
        creds = self._connection.credentials or {}
        config = self._connection.config or {}
        return creds.get('instance_url') or config.get('instance_url') or ''

    @instance_url.setter
    def instance_url(self, value: str) -> None:
        creds = dict(self._connection.credentials or {})
        creds['instance_url'] = value or ''
        self._connection.credentials = creds

    @property
    def salesforce_org_id(self) -> str:
        return (self._connection.config or {}).get('salesforce_org_id', '')

    @property
    def salesforce_user_id(self) -> str:
        return (self._connection.config or {}).get('salesforce_user_id', '')

    @property
    def outbound_messages_configured(self) -> bool:
        config = self._connection.config or {}
        return bool(
            config.get('outbound_messages_configured') or config.get('auto_sync_configured')
        )

    @outbound_messages_configured.setter
    def outbound_messages_configured(self, value: bool) -> None:
        config = dict(self._connection.config or {})
        config['outbound_messages_configured'] = bool(value)
        config['auto_sync_configured'] = bool(value)
        self._connection.config = config

    def save(self, update_fields=None) -> None:
        fields = None
        if update_fields:
            mapped: set[str] = set()
            for name in update_fields:
                if name in ('access_token_encrypted', 'refresh_token_encrypted', 'instance_url'):
                    mapped.add('credentials')
                elif name == 'outbound_messages_configured':
                    mapped.add('config')
                elif name in ('expires_at', 'updated_at', 'last_error'):
                    mapped.add(name)
            fields = list(mapped) or None
        self._connection.save(update_fields=fields)


class ConnectionGoogleTokenAdapter(ConnectionOAuthAdapter):
    """Duck-types OAuthToken for CalendarService."""

    provider = 'google'

    @property
    def scopes(self) -> list:
        return list(self._connection.scopes or [])

    @property
    def user(self):
        return self._connection.created_by

    @user.setter
    def user(self, value) -> None:
        self._connection.created_by = value


class HubSpotOAuthAdapter(ConnectionOAuthAdapter):
    @property
    def hubspot_portal_id(self) -> str:
        return (self._connection.config or {}).get('hubspot_portal_id', '')

    @property
    def default_sync_event_id(self):
        return (self._connection.config or {}).get('default_sync_event_id')

    @property
    def default_sync_event(self):
        event_id = self.default_sync_event_id
        if not event_id:
            return None
        from apps.events.models import Event

        return Event.objects.filter(id=event_id, workspace_id=self.workspace_id).first()


class AttioOAuthAdapter(ConnectionOAuthAdapter):
    @property
    def default_sync_event_id(self):
        return (self._connection.config or {}).get('default_sync_event_id')

    @property
    def default_sync_event(self):
        event_id = self.default_sync_event_id
        if not event_id:
            return None
        from apps.events.models import Event
        return Event.objects.filter(id=event_id, workspace_id=self.workspace_id).first()

    @property
    def webhook_secret(self) -> str:
        return (self._connection.credentials or {}).get('webhook_secret', '')

    @webhook_secret.setter
    def webhook_secret(self, value: str) -> None:
        creds = dict(self._connection.credentials or {})
        creds['webhook_secret'] = value or ''
        self._connection.credentials = creds

    def save(self, update_fields=None) -> None:
        fields = None
        if update_fields:
            mapped: set[str] = set()
            for name in update_fields:
                if name in ('access_token_encrypted', 'refresh_token_encrypted', 'webhook_secret'):
                    mapped.add('credentials')
                elif name in ('expires_at', 'updated_at', 'last_error'):
                    mapped.add(name)
            fields = list(mapped) or None
        self._connection.save(update_fields=fields)


class CalendlyOAuthAdapter(ConnectionOAuthAdapter):
    """Calendly credentials backed by Connection."""

    is_active = True

    def __init__(self, connection: Connection, user):
        super().__init__(connection)
        self.user = user
        self.user_id = getattr(user, 'pk', user)

    @property
    def calendly_user_uri(self) -> str:
        config = self._connection.config or {}
        return config.get('calendly_user_uri') or config.get('user_uri') or ''

    @property
    def calendly_organization_uri(self) -> str:
        return (self._connection.config or {}).get('calendly_organization_uri', '')

    @property
    def calendly_email(self) -> str:
        return (self._connection.config or {}).get('calendly_email', '')

    @property
    def calendly_name(self) -> str:
        return (self._connection.config or {}).get('calendly_name', '')

    @property
    def oauth_app(self) -> str:
        """Calendly OAuth app used at connect time ('default' or 'olai')."""
        return (self._connection.config or {}).get('oauth_app', '') or 'default'

    @property
    def webhook_id(self) -> str:
        return (self._connection.config or {}).get('webhook_id', '')

    @webhook_id.setter
    def webhook_id(self, value: str) -> None:
        config = dict(self._connection.config or {})
        config['webhook_id'] = value or ''
        self._connection.config = config

    @property
    def last_synced_at(self):
        return self._connection.last_sync_at

    @last_synced_at.setter
    def last_synced_at(self, value) -> None:
        self._connection.last_sync_at = value

    @property
    def raw_response(self) -> dict:
        return (self._connection.config or {}).get('raw_response', {})

    @raw_response.setter
    def raw_response(self, value) -> None:
        config = dict(self._connection.config or {})
        config['raw_response'] = value or {}
        self._connection.config = config

    def save(self, update_fields=None) -> None:
        fields = None
        if update_fields:
            mapped: set[str] = set()
            for name in update_fields:
                if name in ('access_token_encrypted', 'refresh_token_encrypted'):
                    mapped.add('credentials')
                elif name == 'last_synced_at':
                    mapped.add('last_sync_at')
                elif name in ('raw_response', 'webhook_id'):
                    mapped.add('config')
                elif name in ('expires_at', 'updated_at', 'last_error'):
                    mapped.add(name)
            fields = list(mapped) or None
        self._connection.save(update_fields=fields)


def resolve_hubspot_auth(workspace_id) -> HubSpotOAuthAdapter | None:
    connection = get_active_connection(workspace_id, 'hubspot')
    if connection and connection.auth_type == AuthType.OAUTH2:
        return HubSpotOAuthAdapter(connection)
    return None


def resolve_attio_auth(workspace_id) -> AttioOAuthAdapter | None:
    connection = get_active_connection(workspace_id, 'attio')
    if connection and connection.auth_type == AuthType.OAUTH2:
        return AttioOAuthAdapter(connection)
    return None


def resolve_pipedrive_auth(workspace_id) -> PipedriveOAuthAdapter | None:
    connection = get_active_connection(workspace_id, 'pipedrive')
    if connection and connection.auth_type == AuthType.OAUTH2:
        return PipedriveOAuthAdapter(connection)
    return None


def resolve_salesforce_auth(workspace_id) -> SalesforceOAuthAdapter | None:
    connection = get_active_connection(workspace_id, 'salesforce')
    if connection and connection.auth_type == AuthType.OAUTH2:
        return SalesforceOAuthAdapter(connection)
    return None


def resolve_calendly_integration(workspace_id, user) -> CalendlyOAuthAdapter | None:
    connection = get_active_connection(workspace_id, 'calendly', user=user)
    if connection and connection.auth_type == AuthType.OAUTH2:
        return CalendlyOAuthAdapter(connection, user)
    return None


def resolve_calendly_by_organization(organization_uri: str) -> CalendlyOAuthAdapter | None:
    if not organization_uri:
        return None
    for connection in Connection.objects.filter(
        provider_key='calendly',
        status=ConnectionStatus.CONNECTED,
    ).select_related('created_by', 'workspace'):
        config = connection.config or {}
        org_uri = config.get('calendly_organization_uri') or ''
        if org_uri and org_uri == organization_uri and connection.created_by_id:
            return CalendlyOAuthAdapter(connection, connection.created_by)
    return None


class KnowlarityConnectionAdapter:
    """Stand-in for removed KnowlarityIntegration — backed by Connection."""

    def __init__(self, connection: Connection):
        self._connection = connection
        self.workspace = connection.workspace
        self.workspace_id = connection.workspace_id
        self.user = connection.created_by

    @property
    def knowlarity_number(self) -> str:
        return self._connection.external_account_id or ''

    @property
    def channel(self) -> str:
        return (self._connection.config or {}).get('knowlarity_channel', 'Basic')

    @property
    def sr_api_key(self) -> str:
        return (self._connection.credentials or {}).get('sr_api_key', '')

    @property
    def x_api_key(self) -> str:
        return (self._connection.credentials or {}).get('x_api_key', '')

    @property
    def webhook_secret(self) -> str:
        return (self._connection.credentials or {}).get('webhook_secret', '')

    @property
    def call_status_custom_field(self) -> str:
        return (self._connection.config or {}).get('call_status_custom_field', 'call_status')

    @property
    def form_id(self):
        return (self._connection.config or {}).get('form_id')

    @property
    def form(self):
        form_id = self.form_id
        if not form_id:
            return None
        from apps.forms.models import Form

        return Form.objects.filter(id=form_id, workspace_id=self.workspace_id).first()

    @property
    def default_event_id(self):
        return (self._connection.config or {}).get('default_event_id')

    @property
    def default_event(self):
        event_id = self.default_event_id
        if not event_id:
            return None
        from apps.events.models import Event

        return Event.objects.filter(id=event_id, workspace_id=self.workspace_id).first()

    @property
    def notifications_registered(self) -> bool:
        return bool((self._connection.config or {}).get('notifications_registered'))

    @notifications_registered.setter
    def notifications_registered(self, value: bool) -> None:
        config = dict(self._connection.config or {})
        config['notifications_registered'] = bool(value)
        self._connection.config = config

    @property
    def last_event_at(self):
        from django.utils.dateparse import parse_datetime

        val = (self._connection.config or {}).get('last_event_at')
        if val:
            parsed = parse_datetime(val) if isinstance(val, str) else val
            if parsed:
                return parsed
        return self._connection.last_sync_at

    @last_event_at.setter
    def last_event_at(self, value) -> None:
        config = dict(self._connection.config or {})
        config['last_event_at'] = value.isoformat() if value else None
        self._connection.config = config
        self._connection.last_sync_at = value

    def save(self, update_fields=None) -> None:
        fields: set[str] = {'updated_at'}
        if update_fields:
            for name in update_fields:
                if name in ('notifications_registered', 'last_event_at'):
                    fields.add('config')
                    if name == 'last_event_at':
                        fields.add('last_sync_at')
        self._connection.updated_at = timezone.now()
        self._connection.save(update_fields=list(fields))


def resolve_knowlarity_connection(
    workspace_id,
    *,
    knowlarity_number: str | None = None,
    connection: Connection | None = None,
) -> KnowlarityConnectionAdapter | None:
    if connection is not None:
        if connection.status != ConnectionStatus.CONNECTED:
            return None
        return KnowlarityConnectionAdapter(connection)

    qs = Connection.objects.filter(
        workspace_id=workspace_id,
        provider_key='knowlarity',
        status=ConnectionStatus.CONNECTED,
    )
    if knowlarity_number:
        match = qs.filter(external_account_id=knowlarity_number).first()
        if match:
            return KnowlarityConnectionAdapter(match)
    conn = qs.first()
    return KnowlarityConnectionAdapter(conn) if conn else None


def resolve_google_oauth_token(workspace, user) -> ConnectionGoogleTokenAdapter | None:
    connection = get_active_connection(workspace.id, 'google-calendar', user=user)
    if connection and connection.auth_type == AuthType.OAUTH2:
        return ConnectionGoogleTokenAdapter(connection)
    return None


class ConnectionMicrosoftTokenAdapter(ConnectionOAuthAdapter):
    """Duck-types OAuthToken for MicrosoftCalendarService."""

    provider = 'microsoft'

    @property
    def scopes(self) -> list:
        return list(self._connection.scopes or [])

    @property
    def user(self):
        return self._connection.created_by

    @user.setter
    def user(self, value) -> None:
        self._connection.created_by = value


def resolve_microsoft_oauth_token(
    workspace, user
) -> 'ConnectionMicrosoftTokenAdapter | None':
    """Return an active Microsoft Calendar token adapter for workspace/user."""
    connection = get_active_connection(
        workspace.id, 'microsoft-calendar', user=user
    )
    if connection and connection.auth_type == AuthType.OAUTH2:
        return ConnectionMicrosoftTokenAdapter(connection)
    return None


@dataclass
class HubSpotAutoSyncTarget:
    workspace_id: UUID
    event_id: str
    user: Any


def iter_hubspot_auto_sync_targets():
    """Yield auto-sync jobs from Connection.config."""
    seen: set = set()

    for connection in Connection.objects.filter(
        provider_key='hubspot',
        status=ConnectionStatus.CONNECTED,
    ).select_related('created_by', 'workspace'):
        event_id = (connection.config or {}).get('default_sync_event_id')
        if not event_id or not connection.created_by_id:
            continue
        key = str(connection.workspace_id)
        if key in seen:
            continue
        seen.add(key)
        yield HubSpotAutoSyncTarget(
            workspace_id=connection.workspace_id,
            event_id=str(event_id),
            user=connection.created_by,
        )


def set_hubspot_default_sync_event(connection: Connection, event) -> None:
    """Persist default sync event on Connection.config."""
    config = dict(connection.config or {})
    config['default_sync_event_id'] = str(event.id)
    connection.config = config
    connection.updated_at = timezone.now()
    connection.save(update_fields=['config', 'updated_at'])


class SlackOAuthAdapter(ConnectionOAuthAdapter):
    """Slack credentials backed by Connection."""
    pass


def resolve_slack_auth(workspace_id) -> SlackOAuthAdapter | None:
    connection = get_active_connection(workspace_id, "slack")
    if connection and connection.auth_type == AuthType.OAUTH2:
        return SlackOAuthAdapter(connection)
    return None


class ZohoCRMOAuthAdapter(ConnectionOAuthAdapter):
    @property
    def api_domain(self) -> str:
        creds = self._connection.credentials or {}
        config = self._connection.config or {}
        return creds.get("api_domain") or config.get("api_domain") or ""

    @api_domain.setter
    def api_domain(self, value: str) -> None:
        creds = dict(self._connection.credentials or {})
        creds["api_domain"] = value or ""
        self._connection.credentials = creds

    @property
    def organization_id(self) -> str:
        return (self._connection.config or {}).get("organization_id", "")

    @property
    def organization_name(self) -> str:
        return (self._connection.config or {}).get("organization_name", "")

    @property
    def connected_user(self) -> str:
        return (self._connection.config or {}).get("connected_user", "")

    @property
    def data_center(self) -> str:
        return (self._connection.config or {}).get("data_center", "")

    @property
    def default_sync_event_id(self):
        return (self._connection.config or {}).get("default_sync_event_id")

    @property
    def default_sync_event(self):
        event_id = self.default_sync_event_id
        if not event_id:
            return None

        from apps.events.models import Event

        return Event.objects.filter(
            id=event_id,
            workspace_id=self.workspace_id,
        ).first()

    @property
    def auto_sync_configured(self) -> bool:
        return bool(
            (self._connection.config or {}).get("auto_sync_configured")
        )

    @auto_sync_configured.setter
    def auto_sync_configured(self, value: bool) -> None:
        config = dict(self._connection.config or {})
        config["auto_sync_configured"] = bool(value)
        self._connection.config = config

    def save(self, update_fields=None) -> None:
        fields = None

        if update_fields:
            mapped = set()

            for name in update_fields:
                if name in (
                    "access_token_encrypted",
                    "refresh_token_encrypted",
                    "api_domain",
                ):
                    mapped.add("credentials")

                elif name == "auto_sync_configured":
                    mapped.add("config")

                elif name in (
                    "expires_at",
                    "updated_at",
                    "last_error",
                ):
                    mapped.add(name)

            fields = list(mapped) or None

        self._connection.save(update_fields=fields)


class MicrosoftDynamics365OAuthAdapter(ConnectionOAuthAdapter):
    @property
    def resource_url(self) -> str:
        creds = self._connection.credentials or {}
        config = self._connection.config or {}
        return creds.get("resource_url") or config.get("resource_url") or ""

    @resource_url.setter
    def resource_url(self, value: str) -> None:
        config = dict(self._connection.config or {})
        config["resource_url"] = value or ""
        self._connection.config = config

    @property
    def organization_id(self) -> str:
        return (self._connection.config or {}).get("organization_id", "")

    @property
    def organization_name(self) -> str:
        return (self._connection.config or {}).get("organization_name", "")

    @property
    def connected_user(self) -> str:
        return (self._connection.config or {}).get("connected_user", "")

    @property
    def default_sync_event_id(self):
        return (self._connection.config or {}).get("default_sync_event_id")

    @property
    def default_sync_event(self):
        event_id = self.default_sync_event_id
        if not event_id:
            return None

        from apps.events.models import Event
        return Event.objects.filter(
            id=event_id,
            workspace_id=self.workspace_id,
        ).first()

    @property
    def auto_sync_configured(self) -> bool:
        return bool(
            (self._connection.config or {}).get("auto_sync_configured")
        )

    @auto_sync_configured.setter
    def auto_sync_configured(self, value: bool) -> None:
        config = dict(self._connection.config or {})
        config["auto_sync_configured"] = bool(value)
        self._connection.config = config

    def save(self, update_fields=None) -> None:
        fields = None

        if update_fields:
            mapped = set()

            for name in update_fields:
                if name in (
                    "access_token_encrypted",
                    "refresh_token_encrypted",
                ):
                    mapped.add("credentials")

                elif name in ("auto_sync_configured", "resource_url"):
                    mapped.add("config")

                elif name in (
                    "expires_at",
                    "updated_at",
                    "last_error",
                ):
                    mapped.add(name)

            fields = list(mapped) or None

        self._connection.save(update_fields=fields)


def resolve_zoho_crm_auth(workspace_id) -> ZohoCRMOAuthAdapter | None:
    connection = get_active_connection(workspace_id, "zoho-crm")

    if connection and connection.auth_type == AuthType.OAUTH2:
        return ZohoCRMOAuthAdapter(connection)

    return None


def resolve_microsoft_dynamics_365_auth(workspace_id) -> MicrosoftDynamics365OAuthAdapter | None:
    connection = get_active_connection(workspace_id, "microsoft-dynamics-365")

    if connection and connection.auth_type == AuthType.OAUTH2:
        return MicrosoftDynamics365OAuthAdapter(connection)

    return None


@dataclass
class ZohoCrmAutoSyncTarget:
    workspace_id: UUID
    event_id: str
    user: Any


def iter_zoho_crm_auto_sync_targets():
    """Yield Zoho CRM auto-sync jobs from Connection.config."""
    seen: set = set()

    for connection in Connection.objects.filter(
        provider_key='zoho-crm',
        status=ConnectionStatus.CONNECTED,
    ).select_related('created_by', 'workspace'):
        event_id = (connection.config or {}).get('default_sync_event_id')
        if not event_id or not connection.created_by_id:
            continue
        key = str(connection.workspace_id)
        if key in seen:
            continue
        seen.add(key)
        yield ZohoCrmAutoSyncTarget(
            workspace_id=connection.workspace_id,
            event_id=str(event_id),
            user=connection.created_by,
        )


def set_zoho_crm_default_sync_event(connection: Connection, event) -> None:
    """Persist default sync event on Connection.config."""
    config = dict(connection.config or {})
    config['default_sync_event_id'] = str(event.id)
    connection.config = config
    connection.updated_at = timezone.now()
    connection.save(update_fields=['config', 'updated_at'])


@dataclass
class AttioAutoSyncTarget:
    workspace_id: UUID
    event_id: str
    user: Any


def iter_attio_auto_sync_targets():
    """Yield Attio auto-sync jobs from Connection.config."""
    seen: set = set()

    for connection in Connection.objects.filter(
        provider_key='attio',
        status=ConnectionStatus.CONNECTED,
    ).select_related('created_by', 'workspace'):
        event_id = (connection.config or {}).get('default_sync_event_id')
        if not event_id or not connection.created_by_id:
            continue
        key = str(connection.workspace_id)
        if key in seen:
            continue
        seen.add(key)
        yield AttioAutoSyncTarget(
            workspace_id=connection.workspace_id,
            event_id=str(event_id),
            user=connection.created_by,
        )


def set_attio_default_sync_event(connection: Connection, event) -> None:
    """Persist default sync event on Connection.config."""
    config = dict(connection.config or {})
    config['default_sync_event_id'] = str(event.id)
    connection.config = config
    connection.updated_at = timezone.now()
    connection.save(update_fields=['config', 'updated_at'])


class TeamsOAuthAdapter(ConnectionOAuthAdapter):
    """Teams credentials backed by Connection."""
    pass


def resolve_teams_auth(workspace_id) -> TeamsOAuthAdapter | None:
    connection = get_active_connection(workspace_id, "teams")
    if connection and connection.auth_type == AuthType.OAUTH2:
        return TeamsOAuthAdapter(connection)
    return None


@dataclass
class MicrosoftDynamics365AutoSyncTarget:
    workspace_id: UUID
    event_id: str
    user: Any


def iter_microsoft_dynamics_365_auto_sync_targets():
    """Yield Microsoft Dynamics 365 auto-sync jobs from Connection.config."""
    seen: set = set()

    for connection in Connection.objects.filter(
        provider_key='microsoft-dynamics-365',
        status=ConnectionStatus.CONNECTED,
    ).select_related('created_by', 'workspace'):
        event_id = (connection.config or {}).get('default_sync_event_id')
        if not event_id or not connection.created_by_id:
            continue
        key = str(connection.workspace_id)
        if key in seen:
            continue
        seen.add(key)
        yield MicrosoftDynamics365AutoSyncTarget(
            workspace_id=connection.workspace_id,
            event_id=str(event_id),
            user=connection.created_by,
        )


def set_microsoft_dynamics_365_default_sync_event(connection: Connection, event) -> None:
    """Persist default sync event on Connection.config."""
    config = dict(connection.config or {})
    config['default_sync_event_id'] = str(event.id)
    connection.config = config
    connection.updated_at = timezone.now()
    connection.save(update_fields=['config', 'updated_at'])
