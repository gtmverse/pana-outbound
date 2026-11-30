"""
CRM live-update webhooks: verification through the webhook gateway, Zoho
channel registration and renewal, and replace-on-register for Pipedrive and
Attio.
"""

import json
from datetime import timedelta
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIRequestFactory

from apps.integrations import tasks
from apps.integrations.services import attio_service, connector_runtime, pipedrive_service, zohocrmservice
from apps.integrations.services.credential_resolver import (
    AttioOAuthAdapter,
    PipedriveOAuthAdapter,
    ZohoCRMOAuthAdapter,
)
from apps.integrations.services.webhook_url import build_public_webhook_url
from apps.integrations.tests.test_crm_event_fields import CrmEventFieldsBase, _resp


def _zoho_post(workspace_id, body, query=""):
    return APIRequestFactory().post(
        f"/api/v1/integrations/webhooks/zoho-crm/{workspace_id}/{query}",
        data=json.dumps(body),
        content_type="application/json",
    )


@override_settings(ZOHO_CRM_WEBHOOK_TOKEN="", DEBUG=False)
class ZohoWebhookTests(CrmEventFieldsBase):
    provider_key = "zoho-crm"

    def setUp(self):
        super().setUp()
        self.connection = self._connection(
            credentials={"webhook_secret": "zoho-conn-secret"},
            config={"api_domain": "https://www.zohoapis.com"},
        )

    def _notification(self, token):
        return {
            "module": "Contacts", "operation": "update", "server_time": 1760000000000,
            "ids": ["z1"], "channel_id": 1, "token": token,
        }

    def test_gateway_rejects_a_notification_with_the_wrong_token(self):
        request = _zoho_post(self.workspace.id, self._notification("not-it"))
        with patch.object(zohocrmservice, "handle_contact_webhook") as mock_handle:
            response = connector_runtime.handle_webhook_via_connector("zoho-crm", request, self.workspace.id)
        self.assertEqual(response.status_code, 401)
        mock_handle.assert_not_called()

    def test_gateway_accepts_the_token_zoho_echoes_in_the_body(self):
        request = _zoho_post(self.workspace.id, self._notification("zoho-conn-secret"))
        with patch.object(zohocrmservice, "handle_contact_webhook", return_value={"status": "ok", "updated": 0}) as mock_handle:
            response = connector_runtime.handle_webhook_via_connector("zoho-crm", request, self.workspace.id)
        self.assertEqual(response.status_code, 200)
        mock_handle.assert_called_once()

    @override_settings(ZOHO_CRM_WEBHOOK_TOKEN="server-wide")
    def test_a_channel_registered_with_the_server_token_still_verifies(self):
        request = _zoho_post(self.workspace.id, self._notification("server-wide"))
        self.assertTrue(zohocrmservice.verify_zoho_webhook_request(request, self.connection))

    def test_register_uses_the_connection_token_and_disables_the_old_channel(self):
        self.connection.config = {"api_domain": "https://www.zohoapis.com", "webhook_channel_id": 42}
        self.connection.save(update_fields=["config"])
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "post", return_value=_resp(200, {"watch": [{"status": "success"}]})
        ) as mock_post, patch.object(zohocrmservice.requests, "delete") as mock_delete:
            ok, err = zohocrmservice.register_webhook(
                ZohoCRMOAuthAdapter(self.connection), "https://api.pana.test/hook/"
            )

        self.assertTrue(ok, err)
        watch = mock_post.call_args.kwargs["json"]["watch"][0]
        self.assertEqual(watch["token"], "zoho-conn-secret")
        self.assertEqual(watch["notify_url"], "https://api.pana.test/hook/")
        self.connection.refresh_from_db()
        self.assertEqual(self.connection.config["webhook_channel_id"], watch["channel_id"])
        self.assertEqual(self.connection.config["webhook_notify_url"], "https://api.pana.test/hook/")
        self.assertEqual(mock_delete.call_args.kwargs["params"], {"channel_ids": "42"})

    def test_register_creates_a_token_when_the_connection_has_none(self):
        self.connection.credentials = {"access_token": "token", "refresh_token": "refresh"}
        self.connection.save(update_fields=["credentials"])
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "post", return_value=_resp(200, {"watch": [{"status": "success"}]})
        ) as mock_post:
            zohocrmservice.register_webhook(ZohoCRMOAuthAdapter(self.connection), "https://api.pana.test/hook/")

        self.connection.refresh_from_db()
        secret = self.connection.credentials["webhook_secret"]
        self.assertTrue(0 < len(secret) <= 50)
        self.assertEqual(mock_post.call_args.kwargs["json"]["watch"][0]["token"], secret)

    def test_renew_extends_the_same_channel(self):
        self.connection.config = {
            "api_domain": "https://www.zohoapis.com", "webhook_channel_id": 42,
            "webhook_notify_url": "https://api.pana.test/hook/",
            "webhook_channel_expiry": (timezone.now() + timedelta(hours=2)).isoformat(),
        }
        self.connection.save(update_fields=["config"])
        self.assertTrue(zohocrmservice.channel_needs_renewal(self.connection))
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "patch", return_value=_resp(200, {"watch": [{"code": "SUCCESS"}]})
        ) as mock_patch, patch.object(zohocrmservice.requests, "post") as mock_post:
            ok, err = zohocrmservice.renew_webhook(ZohoCRMOAuthAdapter(self.connection))

        self.assertTrue(ok, err)
        self.assertEqual(mock_patch.call_args.kwargs["json"]["watch"][0]["channel_id"], 42)
        mock_post.assert_not_called()
        self.connection.refresh_from_db()
        self.assertFalse(zohocrmservice.channel_needs_renewal(self.connection))

    def test_renew_registers_a_new_channel_when_the_old_one_lapsed(self):
        self.connection.config = {
            "api_domain": "https://www.zohoapis.com", "webhook_channel_id": 42,
            "webhook_notify_url": "https://api.pana.test/hook/",
        }
        self.connection.save(update_fields=["config"])
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "patch", return_value=_resp(400, {"watch": [{"code": "INVALID_DATA"}]})
        ), patch.object(
            zohocrmservice.requests, "post", return_value=_resp(200, {"watch": [{"status": "success"}]})
        ) as mock_post, patch.object(zohocrmservice.requests, "delete"):
            ok, err = zohocrmservice.renew_webhook(ZohoCRMOAuthAdapter(self.connection))

        self.assertTrue(ok, err)
        mock_post.assert_called_once()
        self.connection.refresh_from_db()
        self.assertNotEqual(self.connection.config["webhook_channel_id"], 42)

    def test_renewal_task_only_touches_channels_close_to_expiry(self):
        self.connection.config = {
            "api_domain": "https://www.zohoapis.com", "webhook_channel_id": 42,
            "webhook_notify_url": "https://api.pana.test/hook/",
            "webhook_channel_expiry": (timezone.now() + timedelta(hours=20)).isoformat(),
        }
        self.connection.save(update_fields=["config"])
        with patch.object(zohocrmservice, "renew_webhook", return_value=(True, None)) as mock_renew:
            tasks.renew_zoho_crm_webhooks()
            mock_renew.assert_not_called()

            self.connection.config = dict(
                self.connection.config,
                webhook_channel_expiry=(timezone.now() + timedelta(hours=3)).isoformat(),
            )
            self.connection.save(update_fields=["config"])
            tasks.renew_zoho_crm_webhooks()
            mock_renew.assert_called_once()


class ReplaceOnRegisterTests(CrmEventFieldsBase):
    provider_key = "pipedrive"

    def test_pipedrive_replaces_a_webhook_at_the_same_url(self):
        connection = self._connection(
            credentials={"webhook_secret": "new-secret"}, config={"pipedrive_api_domain": "acme.pipedrive.com"}
        )
        url = "https://api.pana.test/api/v1/integrations/webhooks/pipedrive/ws/"
        existing = {"data": [
            {"id": 9, "subscription_url": url, "event_object": "person"},
            {"id": 10, "subscription_url": "https://elsewhere.test/", "event_object": "person"},
        ]}
        with patch.object(pipedrive_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            pipedrive_service.requests, "get", return_value=_resp(200, existing)
        ), patch.object(pipedrive_service.requests, "delete") as mock_delete, patch.object(
            pipedrive_service.requests, "post", return_value=_resp(201, {"data": {"id": 11}})
        ) as mock_post:
            ok, err = pipedrive_service.register_webhook(PipedriveOAuthAdapter(connection), url)

        self.assertTrue(ok, err)
        self.assertEqual([c.args[0] for c in mock_delete.call_args_list], ["https://acme.pipedrive.com/v1/webhooks/9"])
        self.assertEqual(mock_post.call_args.kwargs["json"]["http_auth_password"], "new-secret")

    def test_attio_clears_webhooks_at_the_same_url_before_creating(self):
        self.provider_key = "attio"
        connection = self._connection()
        url = "https://api.pana.test/api/v1/integrations/webhooks/attio/ws/"
        existing = {"data": [
            {"id": {"webhook_id": "wh-old"}, "target_url": url},
            {"id": {"webhook_id": "wh-other"}, "target_url": "https://elsewhere.test/"},
        ]}
        with patch.object(attio_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            attio_service.requests, "get", return_value=_resp(200, existing)
        ), patch.object(attio_service.requests, "delete") as mock_delete, patch.object(
            attio_service.requests, "post", return_value=_resp(200, {"data": {"secret": "attio-secret"}})
        ):
            ok, err = attio_service.register_webhook(AttioOAuthAdapter(connection), url)

        self.assertTrue(ok, err)
        self.assertEqual([c.args[0] for c in mock_delete.call_args_list], ["https://api.attio.com/v2/webhooks/wh-old"])
        connection.refresh_from_db()
        self.assertEqual(connection.credentials["webhook_secret"], "attio-secret")


class PublicWebhookUrlTests(CrmEventFieldsBase):
    @override_settings(API_BASE_URL="https://eventsapi.pana.test")
    def test_builds_the_scoped_url_for_each_crm(self):
        for provider in ("pipedrive", "zoho-crm", "attio", "microsoft-dynamics-365"):
            self.assertEqual(
                build_public_webhook_url(provider, self.workspace.id),
                f"https://eventsapi.pana.test/api/v1/integrations/webhooks/{provider}/{self.workspace.id}/",
            )

    @override_settings(API_BASE_URL="http://localhost:8000")
    def test_refuses_a_url_a_crm_cannot_reach(self):
        with self.assertRaises(ValueError):
            build_public_webhook_url("pipedrive", self.workspace.id)


class RegisterOnConnectTests(CrmEventFieldsBase):
    provider_key = "pipedrive"

    @override_settings(API_BASE_URL="https://eventsapi.pana.test")
    def test_pipedrive_connect_registers_the_webhook(self):
        from apps.integrations.models import OAuthState
        from apps.integrations.providers.pipedrive.provider import PipedriveConnector

        OAuthState.create_state(
            state="pd-state",
            user_id=str(self.user.id),
            redirect_uri="http://localhost/callback",
            provider="pipedrive",
            workspace_id=str(self.workspace.id),
        )
        tokens = {"access_token": "a", "refresh_token": "r", "expires_in": 3600, "api_domain": "acme.pipedrive.com"}
        with patch.object(pipedrive_service, "exchange_code_for_tokens", return_value=(tokens, None)), patch(
            "apps.integrations.services.pipedrive_fields.provision",
            return_value={"created": [], "reused": [], "errors": [], "field_map": {}},
        ), patch.object(pipedrive_service, "register_webhook", return_value=(True, None)) as mock_register:
            result = PipedriveConnector().complete_connect(
                self.workspace, self.user, code="c", state="pd-state", redirect_uri="http://localhost/callback"
            )

        self.assertTrue(result["webhook_registered"])
        self.assertEqual(
            mock_register.call_args.args[1],
            f"https://eventsapi.pana.test/api/v1/integrations/webhooks/pipedrive/{self.workspace.id}/",
        )
