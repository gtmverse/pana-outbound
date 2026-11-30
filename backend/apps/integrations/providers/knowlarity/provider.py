"""Knowlarity telephony connector — Connection-only (Phase 12)."""

from __future__ import annotations

import hmac
import secrets
from typing import Any

from django.conf import settings

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.providers.mixins.api_key import ApiKeyConnector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services.credential_resolver import KnowlarityConnectionAdapter
from apps.integrations.services.knowlarity_service import (
    create_lead_from_call_end,
    ensure_call_status_custom_field,
    ensure_knowlarity_capture_form,
    is_call_end_event,
    register_knowlarity_notifications,
)

KNOWLARITY_STREAM_URL = 'https://konnect.knowlarity.com:8100/update-stream/{sr_api_key}/konnect'


class KnowlarityConnector(ApiKeyConnector):
    credential_fields = ('sr_api_key', 'x_api_key')

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('knowlarity')

    def connect(
        self,
        workspace,
        user,
        body: dict,
        *,
        webhook_url: str,
    ) -> dict[str, Any]:
        parsed = self.validate_connect_body(body)
        knowlarity_number = (body.get('knowlarity_number') or '').strip()
        channel = (body.get('channel') or parsed['config'].get('channel') or 'Basic').strip()

        call_status_field = ensure_call_status_custom_field(workspace)
        capture_form = ensure_knowlarity_capture_form(workspace, user)

        default_event_id = body.get('default_event_id')
        default_event = None
        if default_event_id:
            from apps.events.models import Event

            default_event = Event.objects.filter(id=default_event_id, workspace=workspace).first()

        existing = Connection.objects.filter(
            workspace=workspace,
            provider_key='knowlarity',
            external_account_id=knowlarity_number,
        ).first()
        webhook_secret = secrets.token_urlsafe(32)
        if existing:
            existing_secret = (existing.credentials or {}).get('webhook_secret')
            if existing_secret:
                webhook_secret = existing_secret

        config = {
            'knowlarity_channel': channel,
            'form_id': str(capture_form.id),
            'default_event_id': str(default_event.id) if default_event else None,
            'call_status_custom_field': (
                body.get('call_status_custom_field') or call_status_field.name
            ),
            'notifications_registered': bool((existing.config or {}).get('notifications_registered'))
            if existing
            else False,
        }

        connection, _created = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key='knowlarity',
            external_account_id=knowlarity_number,
            defaults={
                'created_by': user,
                'auth_type': AuthType.API_KEY,
                'credentials': {
                    'sr_api_key': parsed['credentials']['sr_api_key'],
                    'x_api_key': parsed['credentials']['x_api_key'],
                    'webhook_secret': webhook_secret,
                },
                'config': config,
                'status': ConnectionStatus.CONNECTED,
            },
        )

        adapter = KnowlarityConnectionAdapter(connection)
        register_ok, register_msg = register_knowlarity_notifications(adapter)
        connection.refresh_from_db()

        return {
            'message': 'Knowlarity connected',
            'connection_id': str(connection.id),
            'knowlarity_number': knowlarity_number,
            'webhook_url': webhook_url,
            'webhook_secret': webhook_secret,
            'form_id': str(capture_form.id),
            'call_status_custom_field': config['call_status_custom_field'],
            'notifications_registered': adapter.notifications_registered,
            'notifications_register_message': register_msg if not register_ok else 'ok',
            'stream_url': KNOWLARITY_STREAM_URL.format(sr_api_key='***'),
        }

    def resolve_webhook_connection(
        self,
        workspace_id,
        payload: dict,
    ) -> Connection | None:
        knowlarity_number = (
            payload.get('knowlarity_number')
            or payload.get('k_number')
            or payload.get('dispnumber')
        )
        qs = Connection.objects.filter(
            workspace_id=workspace_id,
            provider_key='knowlarity',
            status=ConnectionStatus.CONNECTED,
        )
        if knowlarity_number:
            match = qs.filter(external_account_id=str(knowlarity_number).strip()).first()
            if match:
                return match
        return qs.first()

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        if request.GET.get('secret') or request.GET.get('webhook_secret'):
            return False
        provided = request.headers.get('X-Knowlarity-Webhook-Secret')
        if not provided or not connection:
            return False
        expected = (connection.credentials or {}).get('webhook_secret', '')
        if not expected:
            return False
        return hmac.compare_digest(provided, expected)

    def handle_webhook(self, connection: Connection, payload: dict) -> dict[str, Any]:
        if connection.status != ConnectionStatus.CONNECTED:
            return {'error': 'Knowlarity not configured', 'status_code': 404}

        if not is_call_end_event(payload):
            return {'status': 'ignored', 'reason': 'not a call-end event'}

        adapter = KnowlarityConnectionAdapter(connection)
        lead = create_lead_from_call_end(adapter, payload)
        if lead:
            return {'status': 'ok', 'lead_id': str(lead.id)}
        return {'status': 'skipped'}

    def disconnect(self, connection: Connection) -> None:
        return None

    def disconnect_workspace(self, workspace) -> int:
        updated, _ = Connection.objects.filter(
            workspace=workspace,
            provider_key='knowlarity',
            status=ConnectionStatus.CONNECTED,
        ).update(status=ConnectionStatus.DISCONNECTED)
        return updated

    def build_webhook_url(self, workspace_id, request=None) -> str:
        api_base = getattr(settings, 'API_BASE_URL', '').rstrip('/')
        path = f'/api/v1/integrations/webhooks/knowlarity/{workspace_id}/'
        if api_base:
            return f'{api_base}{path}'
        if request is not None:
            return request.build_absolute_uri(path)
        return path
