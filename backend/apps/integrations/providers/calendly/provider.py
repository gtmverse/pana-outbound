"""Calendly connector — Connection-only (Phase 12)."""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import secrets
from typing import Any
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.db import transaction
from django.shortcuts import redirect
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.services import calendly_apps
from apps.integrations.services.connection_service import mark_disconnected
from apps.integrations.services.credential_resolver import CalendlyOAuthAdapter
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)

CALENDLY_AUTH_URL = 'https://auth.calendly.com/oauth/authorize'
CALENDLY_TOKEN_URL = 'https://auth.calendly.com/oauth/token'
CALENDLY_API_BASE = 'https://api.calendly.com'
_CALENDLY_HTTP_TIMEOUT = 30


def _query_params(request):
    if request is None:
        return {}
    if hasattr(request, 'query_params'):
        return request.query_params
    return request.GET


def _request_data(request):
    if request is None:
        return {}
    if hasattr(request, 'data'):
        return request.data
    return request.POST


def other_member_calendly_connection(workspace_id, user) -> Connection | None:
    """Active Calendly connection in the workspace owned by someone other than ``user``.

    Calendly is one connection per workspace (the team's paid account), so a
    second member must not be able to connect their own account alongside it.
    """
    if not workspace_id:
        return None
    qs = Connection.objects.filter(
        workspace_id=workspace_id,
        provider_key='calendly',
        status=ConnectionStatus.CONNECTED,
    )
    if user is not None:
        qs = qs.exclude(created_by=user)
    return qs.order_by('-updated_at').first()


def already_connected_message(connection: Connection) -> str:
    config = connection.config or {}
    who = config.get('calendly_email') or config.get('calendly_name') or 'another member'
    return (
        f'Calendly is already connected for this workspace ({who}). '
        'Disconnect it first to connect a different account.'
    )


class CalendlyConnector(OAuth2Connector):
    oauth_provider_name = 'calendly'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('calendly')

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        app = calendly_apps.app_for_redirect_uri(redirect_uri)
        client_id, _secret = calendly_apps.oauth_credentials(app)
        if not client_id:
            raise ValueError('Calendly client ID not configured')
        params = {
            'client_id': client_id,
            'response_type': 'code',
            'redirect_uri': redirect_uri,
            'state': state,
        }
        if calendly_apps.uses_pkce(app):
            params['code_challenge_method'] = 'S256'
            params['code_challenge'] = calendly_apps.pkce_code_challenge(
                calendly_apps.pkce_code_verifier(state)
            )
        return f'{CALENDLY_AUTH_URL}?{urlencode(params)}'

    def exchange_code(self, code: str, redirect_uri: str, state: str = '') -> dict[str, Any]:
        app = calendly_apps.app_for_redirect_uri(redirect_uri)
        client_id, client_secret = calendly_apps.oauth_credentials(app)
        if not all([client_id, client_secret, redirect_uri]):
            raise ValueError('Calendly OAuth not properly configured')

        token_data = {
            'grant_type': 'authorization_code',
            'client_id': client_id,
            'client_secret': client_secret,
            'code': code,
            'redirect_uri': redirect_uri,
        }
        if calendly_apps.uses_pkce(app):
            if not state:
                raise ValueError('OAuth state is required for Calendly PKCE')
            token_data['code_verifier'] = calendly_apps.pkce_code_verifier(state)
        response = requests.post(CALENDLY_TOKEN_URL, data=token_data, timeout=_CALENDLY_HTTP_TIMEOUT)
        response.raise_for_status()
        return response.json()

    def _resolve_redirect_uri(self, request) -> str:
        redirect_uri = ''
        if request is not None:
            params = _query_params(request)
            redirect_uri = (params.get('redirect_uri') or '').strip()
            if not redirect_uri:
                redirect_uri = (_request_data(request).get('redirect_uri') or '').strip()

        if redirect_uri:
            return redirect_uri

        callback_url = getattr(settings, 'CALENDLY_CALLBACK_URL', None)
        if callback_url:
            return callback_url

        api_base = getattr(settings, 'API_BASE_URL', None)
        if api_base:
            return f'{str(api_base).rstrip("/")}/api/v1/integrations/calendly/callback/'

        if request is not None:
            base_url = request.build_absolute_uri('/').rstrip('/')
            redirect_uri = f'{base_url}/api/v1/integrations/calendly/callback/'
            if 'https://' not in redirect_uri and not redirect_uri.startswith('http://localhost'):
                redirect_uri = redirect_uri.replace('http://', 'https://')
            return redirect_uri

        raise ValueError('redirect_uri is required')

    def start_connect(
        self,
        workspace,
        user,
        *,
        redirect_uri: str = '',
        app_domain: str | None = None,
        request=None,
    ) -> dict[str, Any]:
        effective_redirect = calendly_apps.effective_redirect_uri(
            (redirect_uri or '').strip() or self._resolve_redirect_uri(request)
        )

        workspace_id_for_state = str(workspace.id) if workspace else None
        if workspace is None and request is not None:
            params = _query_params(request)
            wid = (params.get('workspace_id') or '').strip()
            if not wid:
                wid = (_request_data(request).get('workspace_id') or '').strip()
            if wid:
                membership = WorkspaceMembership.objects.filter(
                    user=user, workspace_id=wid, is_active=True
                ).first()
                if not membership:
                    raise ValueError('Invalid workspace or not a member')
                workspace_id_for_state = str(membership.workspace_id)

        existing = other_member_calendly_connection(workspace_id_for_state, user)
        if existing is not None:
            raise ValueError(already_connected_message(existing))

        state = secrets.token_urlsafe(32)
        resolved_app_domain = (app_domain or '').strip() or None
        if not resolved_app_domain and request is not None:
            params = _query_params(request)
            resolved_app_domain = (
                (params.get('app_domain') or '').strip()
                or (_request_data(request).get('app_domain') or '').strip()
                or None
            )

        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider='calendly',
            expires_in=600,
            app_domain=resolved_app_domain,
            workspace_id=workspace_id_for_state,
        )
        return {'auth_url': self.build_authorize_url(effective_redirect, state)}

    def _fetch_calendly_user(self, access_token: str) -> dict[str, Any]:
        headers = {'Authorization': f'Bearer {access_token}'}
        response = requests.get(
            f'{CALENDLY_API_BASE}/users/me',
            headers=headers,
            timeout=_CALENDLY_HTTP_TIMEOUT,
        )
        response.raise_for_status()
        return response.json()

    def _ensure_workspace(self, user, workspace_id_from_state: str | None):
        workspace = None
        if workspace_id_from_state:
            workspace = Workspace.objects.filter(id=workspace_id_from_state).first()
            if workspace and not WorkspaceMembership.objects.filter(
                user=user, workspace=workspace, is_active=True
            ).exists():
                workspace = None
        if not workspace:
            membership = user.memberships.filter(is_active=True).first()
            if membership:
                workspace = membership.workspace
            else:
                workspace = Workspace.objects.filter(owner=user).first()
        if not workspace:
            with transaction.atomic():
                base = (user.name or user.email or 'My').strip() or 'My'
                workspace = Workspace.objects.create(name=f"{base}'s Workspace", owner=user, metadata={})
                WorkspaceMembership.objects.create(
                    user=user, workspace=workspace, role='admin', is_active=True, joined_at=timezone.now()
                )
        return workspace

    def complete_oauth_redirect(self, request):
        """Handle GET OAuth callback from Calendly (returns redirect or error Response)."""
        params = _query_params(request)
        code = params.get('code')
        state = params.get('state')
        error = params.get('error')

        if error:
            return Response(
                {'error': f'Calendly authorization failed: {error}'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not code:
            return Response(
                {'error': 'Authorization code not provided'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user_id, redirect_uri, app_domain_from_state, workspace_id_from_state = OAuthState.get_and_delete(state)
        if not user_id:
            return Response(
                {'error': 'Invalid or expired state parameter. Please try connecting again.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.users.models import User

        try:
            user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

        try:
            token_response = self.exchange_code(code, redirect_uri, state=state)
        except requests.RequestException:
            logger.exception('Calendly token exchange failed')
            return Response(
                {'error': 'Failed to exchange authorization code'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        access_token = token_response.get('access_token')
        refresh_token = token_response.get('refresh_token')
        expires_in = token_response.get('expires_in', 3600)
        expires_at = timezone.now() + timezone.timedelta(seconds=expires_in)

        try:
            user_data = self._fetch_calendly_user(access_token)
        except requests.RequestException:
            logger.exception('Failed to fetch Calendly user profile')
            return Response(
                {'error': 'Failed to fetch Calendly account'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        calendly_user = user_data.get('resource', {})
        calendly_user_uri = calendly_user.get('uri', '')
        calendly_email = calendly_user.get('email', '')
        calendly_name = calendly_user.get('name', '')
        organizations = calendly_user.get('current_organization', '')
        calendly_org_uri = organizations if isinstance(organizations, str) else ''

        workspace = self._ensure_workspace(user, workspace_id_from_state)

        # Re-check here: another member may have connected while this user was
        # on Calendly's consent screen.
        if other_member_calendly_connection(workspace.id, user) is not None:
            target = (app_domain_from_state or '').strip()
            if not target:
                base = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000').rstrip('/')
                target = f'{base}/settings/integrations'
            sep = '&' if '?' in target else '?'
            return redirect(f'{target}{sep}calendly=already_connected')

        connection, _ = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key='calendly',
            external_account_id=str(user.id),
            defaults={
                'created_by': user,
                'auth_type': AuthType.OAUTH2,
                'credentials': {
                    'access_token': access_token,
                    'refresh_token': refresh_token or '',
                },
                'config': {
                    'calendly_user_uri': calendly_user_uri,
                    'calendly_organization_uri': calendly_org_uri,
                    'calendly_email': calendly_email,
                    'calendly_name': calendly_name,
                    'oauth_app': calendly_apps.app_for_redirect_uri(redirect_uri),
                    'raw_response': token_response,
                },
                'status': ConnectionStatus.CONNECTED,
                'expires_at': expires_at,
                'last_error': '',
            },
        )
        adapter = CalendlyOAuthAdapter(connection, user)

        from apps.integrations.api.calendly import register_webhook

        try:
            register_webhook(adapter, request)
        except Exception as exc:
            logger.warning('Failed to register Calendly webhook: %s', exc)

        from apps.integrations.api.calendly import sync_calendly_event_types

        try:
            sync_calendly_event_types(adapter, workspace)
        except Exception as exc:
            logger.warning('Failed to sync Calendly event types after connect: %s', exc)

        target = (app_domain_from_state or '').strip()
        if target:
            sep = '&' if '?' in target else '?'
            return redirect(f'{target}{sep}calendly=connected')
        base = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000').rstrip('/')
        return redirect(f'{base}/settings/integrations?calendly=connected')

    def disconnect_user(self, workspace, user) -> bool:
        connection = Connection.objects.filter(
            workspace=workspace,
            provider_key='calendly',
            external_account_id=str(user.id),
            status=ConnectionStatus.CONNECTED,
        ).first()
        if not connection:
            return False

        adapter = CalendlyOAuthAdapter(connection, user)
        from apps.integrations.api.calendly import delete_webhook

        if adapter.webhook_id:
            try:
                delete_webhook(adapter)
            except Exception as exc:
                logger.warning('Failed to delete Calendly webhook: %s', exc)

        remaining = Connection.objects.filter(
            workspace=workspace,
            provider_key='calendly',
            status=ConnectionStatus.CONNECTED,
        ).exclude(pk=connection.pk).exists()

        mark_disconnected(connection)

        if not remaining:
            from apps.integrations.models import CalendlyEventType

            CalendlyEventType.objects.filter(workspace=workspace).delete()

        return True

    def disconnect(self, connection: Connection) -> None:
        if connection.created_by_id:
            self.disconnect_user(connection.workspace, connection.created_by)

    def verify_global_webhook(self, request) -> bool:
        body = request.body
        signature = request.headers.get('Calendly-Webhook-Signature')
        if not signature:
            return False
        for webhook_signing_key in calendly_apps.webhook_signing_keys():
            expected_signature = hmac.new(
                webhook_signing_key.encode(),
                body,
                hashlib.sha256,
            ).hexdigest()
            if hmac.compare_digest(signature, expected_signature):
                return True
        return False

    def handle_global_webhook_payload(self, payload: dict) -> None:
        from apps.integrations.api.calendly import (
            _log_calendly_utm_survey,
            handle_invitee_canceled,
            handle_invitee_created,
            handle_invitee_updated,
        )

        event_type = payload.get('event')
        data = payload.get('payload', {})
        _log_calendly_utm_survey(payload, f'event={event_type}')

        if event_type == 'invitee.created':
            handle_invitee_created(data)
        elif event_type == 'invitee.canceled':
            handle_invitee_canceled(data)
        elif event_type == 'invitee.updated':
            handle_invitee_updated(data)
        else:
            logger.info('Calendly webhook: no handler for event type %r', event_type)

    def handle_global_webhook(self, request):
        from apps.integrations.api.calendly import _calendly_webhook_stdout

        body = request.body
        logger.info(
            'Calendly webhook inbound: method=%s path=%s content_type=%s body_bytes=%s',
            request.method,
            getattr(request, 'path', ''),
            request.headers.get('Content-Type', ''),
            len(body),
        )
        _calendly_webhook_stdout(
            f"inbound: method={request.method} path={getattr(request, 'path', '')} "
            f"content_type={request.headers.get('Content-Type', '')} body_bytes={len(body)}"
        )

        if not self.verify_global_webhook(request):
            return Response({'error': 'Unauthorized'}, status=status.HTTP_401_UNAUTHORIZED)

        try:
            payload = json.loads(body)
        except json.JSONDecodeError:
            return Response({'error': 'Invalid JSON payload'}, status=status.HTTP_400_BAD_REQUEST)

        self.handle_global_webhook_payload(payload)
        return Response({'status': 'ok'})
