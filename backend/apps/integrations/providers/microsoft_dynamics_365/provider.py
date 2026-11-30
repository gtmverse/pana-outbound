import json
import logging
import secrets
from typing import Any

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services import microsoft_dynamics_365_service

logger = logging.getLogger(__name__)


class MicrosoftDynamics365Connector(OAuth2Connector):
    provider_key = 'microsoft-dynamics-365'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('microsoft-dynamics-365')

    def start_connect(self, workspace, user, redirect_uri, app_domain, **kwargs):
        resource_url = (kwargs.get("resource_url") or "").strip().rstrip("/")
        if not resource_url:
            raise ValueError("Dynamics 365 Environment URL (resource_url) is required")
        if not (resource_url.startswith("https://") or resource_url.startswith("http://")):
            resource_url = f"https://{resource_url}"

        state = secrets.token_urlsafe(32)
        auth_url = microsoft_dynamics_365_service.generate_auth_url(redirect_uri, state, resource_url)
        return {"auth_url": auth_url}

    def complete_connect(self, workspace, user, code, redirect_uri, **kwargs):
        resource_url = (kwargs.get("resource_url") or "").strip().rstrip("/")
        if not resource_url:
            raise ValueError("Dynamics 365 Environment URL (resource_url) is required")
        if not (resource_url.startswith("https://") or resource_url.startswith("http://")):
            resource_url = f"https://{resource_url}"

        token_data, err = microsoft_dynamics_365_service.exchange_code_for_tokens(code, redirect_uri, resource_url)
        if err or not token_data:
            raise ValueError(err or "Token exchange failed")

        from django.utils import timezone
        from datetime import timedelta
        expires_in = int(token_data.get('expires_in', 3600))
        expires_at = timezone.now() + timedelta(seconds=expires_in)

        connection, _ = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key=self.provider_key,
            external_account_id="",
            defaults={
                "created_by": user,
                "auth_type": AuthType.OAUTH2,
                "credentials": {
                    "access_token": token_data["access_token"],
                    "refresh_token": token_data.get("refresh_token"),
                },
                "config": {"resource_url": resource_url},
                "scopes": token_data.get("scope", "").split(" "),
                "status": ConnectionStatus.CONNECTED,
                "expires_at": expires_at,
            },
        )
        payload = {"connected": True}

        # Create the event columns pushes write to (existing ones are reused).
        # A failure here must not fail the connection itself.
        try:
            from apps.integrations.services import crm_fields, dynamics_fields
            from apps.integrations.services.credential_resolver import MicrosoftDynamics365OAuthAdapter

            provision = dynamics_fields.provision(
                MicrosoftDynamics365OAuthAdapter(connection), token_data["access_token"]
            )
            payload["fields"] = crm_fields.provision_response(provision)
        except Exception:
            logger.exception("Dynamics 365 field provisioning failed for workspace %s", workspace.id)

        # Register the Dataverse webhook so contact edits reach Pana live.
        # Needs a public API_BASE_URL and a user allowed to register steps;
        # it can be retried later from the register-webhook endpoint.
        try:
            from apps.integrations.services.credential_resolver import MicrosoftDynamics365OAuthAdapter
            from apps.integrations.services.webhook_url import build_scoped_webhook_url

            webhook_url = build_scoped_webhook_url(self.provider_key, workspace.id)
            ok, webhook_err = microsoft_dynamics_365_service.register_webhook(
                MicrosoftDynamics365OAuthAdapter(connection), webhook_url
            )
            payload["webhook_registered"] = ok
            if not ok:
                logger.warning("Dynamics 365 webhook registration failed for workspace %s: %s", workspace.id, webhook_err)
        except Exception:
            logger.exception("Dynamics 365 webhook registration failed for workspace %s", workspace.id)
        return payload

    def refresh(self, connection: Connection):
        microsoft_dynamics_365_service.refresh_tokens(connection)

    def build_webhook_url(self, workspace):
        from django.conf import settings
        base = settings.API_BASE_URL
        return f"{base}/api/v1/integrations/webhooks/{self.provider_key}/{workspace.id}/"

    def verify_webhook(self, request, connection: Connection | None = None) -> bool:
        return microsoft_dynamics_365_service.verify_dynamics_webhook_request(request, connection)

    def parse_webhook_payload(self, request):
        """
        Dataverse posts its execution context as JSON and the endpoint key as
        ?code=. The key travels with the payload so the handler can check it
        even when the webhook is processed in the background.
        """
        body = request.body
        context = json.loads(body) if body else {}
        if not isinstance(context, dict):
            raise ValueError("Expected a JSON object")
        return {"context": context, "code": request.GET.get("code") or ""}

    def handle_webhook(self, connection, payload):
        return microsoft_dynamics_365_service.handle_contact_event(connection, payload)
