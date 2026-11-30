"""
Microsoft Calendar connector — OAuth2 connect + full event sync.
"""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any

from django.db.models import Q
from django.utils import timezone

from apps.integrations.models import (
    AuthType,
    Connection,
    ConnectionStatus,
    OAuthState,
)
from apps.integrations.oauth_callback import (
    OAuthCallbackError,
    consume_oauth_state,
)
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import (
    ConnectorDefinition,
    get_registry,
)
from apps.integrations.services.microsoft_calendar_service import (
    MicrosoftCalendarService,
)
from apps.onboarding.models import CalendarConnection

logger = logging.getLogger(__name__)


class MicrosoftCalendarConnector(OAuth2Connector):
    oauth_provider_name = "microsoft"

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require("microsoft-calendar")

    def build_authorize_url(
        self,
        redirect_uri: str,
        state: str,
        scopes: list[str] | None = None,
    ) -> str:
        # MicrosoftCalendarService.generate_auth_url() builds the full MS OAuth URL
        return MicrosoftCalendarService.generate_auth_url(
            redirect_uri,
            state,
        )

    def exchange_code(
        self,
        code: str,
        redirect_uri: str,
    ) -> dict[str, Any]:
        tokens = MicrosoftCalendarService.exchange_code_for_tokens(
            code,
            redirect_uri,
        )
        return {
            "access_token": tokens.get("access_token", ""),
            "refresh_token": tokens.get("refresh_token", ""),
            "expires_in": tokens.get("expires_in", 3600),
            "scope": tokens.get("scope", ""),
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

        effective_redirect = (redirect_uri or "").strip()

        if not effective_redirect:
            raise ValueError(
                "redirect_uri is required. "
                "The frontend must pass redirect_uri pointing to "
                "/auth/oauth/callback/?provider=microsoft-calendar"
            )

        state = secrets.token_urlsafe(32)

        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider="microsoft",
            workspace_id=str(workspace.id),
            app_domain=(app_domain or "").strip() or None,
        )

        auth_url = self.build_authorize_url(
            effective_redirect,
            state,
        )

        return {
            "auth_url": auth_url,
            "provider": "microsoft",
        }

    def complete_connect(
        self,
        workspace,
        user,
        *,
        code: str,
        state: str,
        redirect_uri: str | None = None,
    ) -> dict[str, Any]:

        code = (code or "").strip()

        if not code:
            raise ValueError("code is required")

        try:
            ctx = consume_oauth_state(
                state,
                user,
                workspace_id=workspace.id,
                redirect_uri=redirect_uri or None,
            )
        except OAuthCallbackError as exc:
            raise ValueError(exc.message) from exc

        effective_redirect = (
            (redirect_uri or "").strip()
            or ctx.redirect_uri
        )

        token_response = (
            MicrosoftCalendarService.exchange_code_for_tokens(
                code,
                effective_redirect,
            )
        )

        profile = MicrosoftCalendarService.get_user_profile(
            token_response["access_token"]
        )

        expires_in = int(
            token_response.get(
                "expires_in",
                3600,
            )
        )

        expires_at = (
            timezone.now()
            + timedelta(seconds=expires_in)
        )

        scopes = token_response.get("scope", "")

        scope_list = (
            scopes.split(" ")
            if isinstance(scopes, str)
            else list(scopes or [])
        )

        email = (
            profile.get("mail")
            or profile.get("userPrincipalName")
            or user.email
        )

        CalendarConnection.objects.update_or_create(
            user=user,
            defaults={
                "provider": "microsoft",
                "access_token": "stored_in_connection",
                "calendar_email": email,
                "is_connected": True,
                "updated_at": timezone.now(),
            },
        )

        user_key = str(user.id)
        defaults = {
            "created_by": user,
            "auth_type": AuthType.OAUTH2,
            "credentials": {
                "access_token": token_response["access_token"],
                "refresh_token": token_response.get("refresh_token", ""),
            },
            "config": {
                "calendar_email": email,
                "tenant_id": profile.get("tenantId", ""),
                "display_name": profile.get("displayName", ""),
                "microsoft_user_id": profile.get("id", ""),
            },
            "scopes": scope_list,
            "status": ConnectionStatus.CONNECTED,
            "expires_at": expires_at,
            "last_error": "",
        }
        qs = Connection.objects.filter(
            workspace=workspace,
            provider_key="microsoft-calendar",
        )
        connection = (
            qs.filter(external_account_id=user_key).first()
            or qs.filter(created_by=user).first()
        )
        if connection:
            connection.external_account_id = user_key
            for field, value in defaults.items():
                setattr(connection, field, value)
            connection.save()
        else:
            connection, _ = Connection.objects.update_or_create(
                workspace=workspace,
                provider_key="microsoft-calendar",
                external_account_id=user_key,
                defaults=defaults,
            )

        # Sync all existing events to Microsoft Calendar (mirrors Google behaviour)
        self._sync_existing_events(workspace, user)

        return {
            "message": "Microsoft Calendar connected successfully.",
            "provider": "microsoft",
            "connection_id": str(connection.id),
            "calendar_email": email,
            "workspace_id": str(workspace.id),
            "expires_at": expires_at.isoformat(),
            "is_connected": True,
        }

    def refresh(self, connection: Connection) -> dict[str, Any]:
        from apps.integrations.services.credential_resolver import (
            ConnectionMicrosoftTokenAdapter,
        )

        adapter = ConnectionMicrosoftTokenAdapter(connection)
        access_token = MicrosoftCalendarService.ensure_valid_token(
            adapter, force_refresh=True
        )
        connection.refresh_from_db()
        return {
            "access_token": access_token,
            "expires_at": (
                connection.expires_at.isoformat()
                if connection.expires_at
                else None
            ),
        }

    def disconnect(
        self,
        connection: Connection,
    ) -> None:

        Connection.objects.filter(
            pk=connection.pk,
        ).update(
            status=ConnectionStatus.DISCONNECTED
        )

        CalendarConnection.objects.filter(
            user_id=connection.created_by_id,
            provider="microsoft",
        ).delete()

    def disconnect_user(
        self,
        workspace,
        user,
    ) -> bool:

        updated = Connection.objects.filter(
            workspace=workspace,
            provider_key="microsoft-calendar",
            status=ConnectionStatus.CONNECTED,
        ).filter(
            Q(external_account_id=str(user.id)) | Q(created_by=user)
        ).update(
            status=ConnectionStatus.DISCONNECTED
        )
        if not updated:
            return False

        CalendarConnection.objects.filter(
            user=user,
            provider="microsoft",
        ).delete()

        return True

    def _sync_existing_events(self, workspace, user) -> None:
        """
        On first connect, push all calendar-sync-enabled events in this
        workspace to Microsoft Calendar (mirrors GoogleCalendarConnector).
        """
        from apps.events.models.event import Event

        events = Event.objects.filter(
            workspace=workspace,
            calendar_sync_enabled=True,
        )
        for event in events:
            try:
                MicrosoftCalendarService.sync_event_to_microsoft_calendar(
                    event, user, workspace
                )
            except Exception:
                logger.exception(
                    "Initial Microsoft Calendar sync failed for event %s",
                    event.id,
                )