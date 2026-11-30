"""Google Calendar connector — Connection-only (Phase 12)."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any

from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services.calendar_service import CalendarService
from apps.integrations.services.credential_resolver import ConnectionGoogleTokenAdapter
from apps.integrations.services.oauth_service import OAuthService
from apps.onboarding.models import CalendarConnection

logger = logging.getLogger(__name__)


class GoogleCalendarConnector(OAuth2Connector):
    oauth_provider_name = 'google'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('google-calendar')

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        return OAuthService.generate_google_auth_url(redirect_uri, state=state)

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        tokens = CalendarService.exchange_code_for_tokens(code, redirect_uri)
        return {
            'access_token': tokens.get('access_token', ''),
            'refresh_token': tokens.get('refresh_token', ''),
            'expires_in': tokens.get('expires_in', 3600),
            'scope': tokens.get('scope', ''),
        }

    def start_connect(
        self,
        workspace,
        user,
        *,
        redirect_uri: str,
        app_domain: str | None = None,
        request=None,
    ) -> dict[str, Any]:
        effective_redirect = (redirect_uri or '').strip()
        if not effective_redirect and request is not None:
            effective_redirect = (
                f"{request.build_absolute_uri('/').rstrip('/')}/connect-calendar"
            )
        if not effective_redirect:
            raise ValueError('redirect_uri is required')

        state = secrets.token_urlsafe(32)
        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider='google',
            workspace_id=str(workspace.id),
            app_domain=(app_domain or '').strip() or None,
        )
        auth_url = self.build_authorize_url(effective_redirect, state)
        return {'auth_url': auth_url, 'provider': 'google'}

    def complete_connect(
        self,
        workspace,
        user,
        *,
        code: str,
        state: str,
        redirect_uri: str | None = None,
    ) -> dict[str, Any]:
        code = (code or '').strip()
        if not code:
            raise ValueError('code is required')

        try:
            ctx = consume_oauth_state(
                state,
                user,
                workspace_id=workspace.id,
                redirect_uri=redirect_uri or None,
            )
        except OAuthCallbackError as exc:
            raise ValueError(exc.message) from exc

        effective_redirect = (redirect_uri or '').strip() or ctx.redirect_uri
        token_response = CalendarService.exchange_code_for_tokens(code, effective_redirect)

        expires_in = int(token_response.get('expires_in', 3600))
        expires_at = timezone.now() + timedelta(seconds=expires_in)
        scopes = token_response.get('scope', '')
        scope_list = scopes.split(' ') if isinstance(scopes, str) else list(scopes or [])

        CalendarConnection.objects.update_or_create(
            user=user,
            defaults={
                'provider': 'google',
                'access_token': 'stored_in_connection',
                'is_connected': True,
                'calendar_email': user.email,
                'updated_at': timezone.now(),
            },
        )

        connection, _ = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key='google-calendar',
            external_account_id=str(user.id),
            defaults={
                'created_by': user,
                'auth_type': AuthType.OAUTH2,
                'credentials': {
                    'access_token': token_response['access_token'],
                    'refresh_token': token_response.get('refresh_token') or '',
                },
                'scopes': scope_list,
                'config': {'calendar_email': user.email},
                'status': ConnectionStatus.CONNECTED,
                'expires_at': expires_at,
                'last_error': '',
            },
        )

        self._sync_existing_events(workspace, user)

        return {
            'message': 'Google calendar connected successfully and events are being synced',
            'connection_id': str(connection.id),
            'provider': 'google',
            'calendar_email': user.email,
            'is_connected': True,
            'expires_at': expires_at.isoformat(),
            'workspace_id': str(workspace.id),
        }

    def refresh(self, connection: Connection) -> dict[str, Any]:
        adapter = ConnectionGoogleTokenAdapter(connection)
        access_token = CalendarService.ensure_valid_token(adapter, force_refresh=True)
        connection.refresh_from_db()
        return {
            'access_token': access_token,
            'expires_at': connection.expires_at.isoformat() if connection.expires_at else None,
        }

    def disconnect(self, connection: Connection) -> None:
        user_id = connection.created_by_id
        Connection.objects.filter(pk=connection.pk).update(status=ConnectionStatus.DISCONNECTED)
        self._cleanup_onboarding_calendar(user_id, exclude_connection_id=connection.pk)

    def disconnect_user(self, workspace, user) -> bool:
        updated = Connection.objects.filter(
            workspace=workspace,
            provider_key='google-calendar',
            external_account_id=str(user.id),
            status=ConnectionStatus.CONNECTED,
        ).update(status=ConnectionStatus.DISCONNECTED)
        if not updated:
            return False
        self._cleanup_onboarding_calendar(user.id)
        return True

    def _cleanup_onboarding_calendar(self, user_id, *, exclude_connection_id=None) -> None:
        if not user_id:
            return
        qs = Connection.objects.filter(
            created_by_id=user_id,
            provider_key='google-calendar',
            status=ConnectionStatus.CONNECTED,
        )
        if exclude_connection_id is not None:
            qs = qs.exclude(pk=exclude_connection_id)
        if not qs.exists():
            CalendarConnection.objects.filter(user_id=user_id, provider='google').delete()

    def _sync_existing_events(self, workspace, user) -> None:
        from apps.events.models.event import Event

        events = Event.objects.filter(workspace=workspace, calendar_sync_enabled=True)
        for event in events:
            try:
                CalendarService.sync_event_to_google_calendar(event, user, workspace)
            except Exception:
                logger.exception('Initial calendar sync failed for event %s', event.id)
