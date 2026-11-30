import logging
import secrets
from datetime import timedelta

from django.utils import timezone

from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from django.conf import settings
import requests
from urllib.parse import urlencode

logger = logging.getLogger(__name__)


def _register_webhook_on_connect(label, workspace, connection, provider_key) -> bool:
    """
    Register the live-update webhook right after connecting, so nobody has to
    press "Register webhook". Never fails the connection: without a public
    API_BASE_URL (local development) it is skipped and can be registered
    later from the card.
    """
    from apps.integrations.services import zohocrmservice
    from apps.integrations.services.credential_resolver import ZohoCRMOAuthAdapter
    from apps.integrations.services.webhook_url import build_public_webhook_url

    try:
        webhook_url = build_public_webhook_url(provider_key, workspace.id)
        ok, err = zohocrmservice.register_webhook(ZohoCRMOAuthAdapter(connection), webhook_url)
    except ValueError as exc:
        logger.info("%s webhook not registered at connect: %s", label, exc)
        return False
    except Exception:
        logger.exception("%s webhook registration failed for workspace %s", label, workspace.id)
        return False
    if not ok:
        logger.warning("%s webhook registration failed for workspace %s: %s", label, workspace.id, err)
    return ok


class ZohoCrmConnector(OAuth2Connector):
    provider_key = "zoho-crm"
    _expires_at = None

    @classmethod
    def _default_definition(cls):
        from apps.integrations.providers.registry import get_registry
        return get_registry().require("zoho-crm")

    def start_connect(self, workspace, user, redirect_uri, app_domain, **kwargs):
        accounts_domain = self._accounts_domain_for(kwargs.get("api_domain"))
        state = secrets.token_urlsafe(32)
        params = {
            "client_id": settings.ZOHO_CRM_CLIENT_ID,
            "response_type": "code",
            "redirect_uri": redirect_uri,
            "scope": " ".join(self.definition.oauth["scopes"]),
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
        auth_url = f"{accounts_domain}/oauth/v2/auth?{urlencode(params)}"
        return {"auth_url": auth_url}

    def complete_connect(self, workspace, user, code, redirect_uri, **kwargs):
        api_domain = kwargs.get("api_domain", "https://www.zohoapis.in")
        accounts_domain = self._accounts_domain_for(api_domain)

        if not redirect_uri:
            redirect_uri = getattr(settings, "ZOHO_CRM_REDIRECT_URI", None)

        resp = requests.post(f"{accounts_domain}/oauth/v2/token", data={
            "grant_type": "authorization_code",
            "client_id": settings.ZOHO_CRM_CLIENT_ID,
            "client_secret": settings.ZOHO_CRM_CLIENT_SECRET,
            "redirect_uri": redirect_uri,
            "code": code,
        })
        resp.raise_for_status()
        token_data = resp.json()
        if "error" in token_data:
            raise ValueError(token_data["error"])

        expires_in = int(token_data.get('expires_in', 21600))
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
                "config": {"api_domain": api_domain, "accounts_domain": accounts_domain},
                "scopes": token_data.get("scope", "").split(","),
                "status": ConnectionStatus.CONNECTED,
                "expires_at": expires_at,
            },
        )
        payload = {"connected": True}

        # Create the event fields pushes write to (existing ones are reused).
        # A failure here must not fail the connection itself.
        try:
            from apps.integrations.services import crm_fields, zoho_crm_fields
            from apps.integrations.services.credential_resolver import ZohoCRMOAuthAdapter

            provision = zoho_crm_fields.provision(
                ZohoCRMOAuthAdapter(connection), token_data["access_token"]
            )
            payload["fields"] = crm_fields.provision_response(provision)
        except Exception:
            logger.exception("Zoho CRM field provisioning failed for workspace %s", workspace.id)

        payload["webhook_registered"] = _register_webhook_on_connect(
            "Zoho CRM", workspace, connection, "zoho-crm"
        )
        return payload

    def refresh(self, connection: Connection):
        accounts_domain = connection.config.get("accounts_domain", "https://accounts.zoho.in")
        resp = requests.post(f"{accounts_domain}/oauth/v2/token", data={
            "grant_type": "refresh_token",
            "client_id": settings.ZOHO_CRM_CLIENT_ID,
            "client_secret": settings.ZOHO_CRM_CLIENT_SECRET,
            "refresh_token": connection.credentials["refresh_token"],
        })
        resp.raise_for_status()
        data = resp.json()
        connection.credentials["access_token"] = data["access_token"]
        connection.expires_at = self._expires_at(data.get("expires_in"))
        connection.save(update_fields=["credentials", "expires_at"])

    def build_webhook_url(self, workspace):
        base = settings.API_BASE_URL
        return f"{base}/api/v1/integrations/webhooks/{self.provider_key}/{workspace.id}/"

    def verify_webhook(self, request, connection: Connection | None = None) -> bool:
        # Zoho notifications are not signed; the channel's token comes back
        # with every notification and is checked against the connection's.
        from apps.integrations.services import zohocrmservice
        return zohocrmservice.verify_zoho_webhook_request(request, connection)

    def handle_webhook(self, connection, payload):
        from apps.integrations.services import zohocrmservice
        return zohocrmservice.handle_contact_event(connection, payload)

    def _accounts_domain_for(self, api_domain: str) -> str:
        mapping = {
            "https://www.zohoapis.com": "https://accounts.zoho.com",
            "https://www.zohoapis.eu": "https://accounts.zoho.eu",
            "https://www.zohoapis.in": "https://accounts.zoho.in",
            "https://www.zohoapis.com.cn": "https://accounts.zoho.com.cn",
            "https://www.zohoapis.com.au": "https://accounts.zoho.com.au",
            "https://www.zohoapis.jp": "https://accounts.zoho.jp",
        }
        return mapping.get(api_domain, "https://accounts.zoho.com")
