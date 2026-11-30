"""Security tests for integration webhooks and OAuth callback validation."""

import base64
import hashlib
import uuid

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIRequestFactory

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state
from apps.integrations.services import (
    hubspot_service,
    pipedrive_service,
    salesforce_service,
    zohocrmservice,
)
from apps.integrations.services.credential_resolver import (
    PipedriveOAuthAdapter,
    SalesforceOAuthAdapter,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class OAuthCallbackValidationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="oauth@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="OAuth WS")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, is_active=True)

    def test_rejects_user_mismatch(self):
        state = "test-state-token"
        OAuthState.create_state(
            state=state,
            user_id=str(uuid.uuid4()),
            redirect_uri="http://localhost/callback",
            provider="pipedrive",
            workspace_id=str(self.workspace.id),
        )
        with self.assertRaises(OAuthCallbackError) as ctx:
            consume_oauth_state(state, self.user, workspace_id=self.workspace.id)
        self.assertEqual(ctx.exception.status_code, 403)

    def test_rejects_workspace_mismatch(self):
        state = "test-state-token-2"
        OAuthState.create_state(
            state=state,
            user_id=str(self.user.id),
            redirect_uri="http://localhost/callback",
            provider="pipedrive",
            workspace_id=str(uuid.uuid4()),
        )
        with self.assertRaises(OAuthCallbackError) as ctx:
            consume_oauth_state(state, self.user, workspace_id=self.workspace.id)
        self.assertEqual(ctx.exception.status_code, 403)


class HubSpotWebhookVerificationTests(TestCase):
    def test_verify_hubspot_signature_v1(self):
        secret = "test-secret"
        body = b'[{"eventId":1}]'
        expected = hashlib.sha256((secret + body.decode()).encode()).hexdigest()
        self.assertTrue(hubspot_service.verify_hubspot_signature(secret, body, expected))

    @override_settings(DEBUG=False, HUBSPOT_CLIENT_SECRET="")
    def test_rejects_when_secret_not_configured_in_production(self):
        factory = APIRequestFactory()
        request = factory.post("/webhook/", b"[]", content_type="application/json")
        self.assertFalse(hubspot_service.verify_hubspot_webhook_request(request))

    @override_settings(DEBUG=True, HUBSPOT_CLIENT_SECRET="")
    def test_allows_in_debug_without_secret(self):
        factory = APIRequestFactory()
        request = factory.post("/webhook/", b"[]", content_type="application/json")
        self.assertTrue(hubspot_service.verify_hubspot_webhook_request(request))

    @override_settings(DEBUG=False, HUBSPOT_CLIENT_SECRET="configured-secret")
    def test_rejects_missing_signature_when_secret_configured(self):
        factory = APIRequestFactory()
        request = factory.post("/webhook/", b"[]", content_type="application/json")
        self.assertFalse(hubspot_service.verify_hubspot_webhook_request(request))


class PipedriveWebhookVerificationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="pd@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="PD WS")
        connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'enc', 'webhook_secret': 'super-secret'},
            created_by=self.user,
        )
        self.integration = PipedriveOAuthAdapter(connection)

    def test_verify_basic_auth(self):
        factory = APIRequestFactory()
        creds = base64.b64encode(b"webhook:super-secret").decode()
        request = factory.post(
            "/webhook/",
            {},
            HTTP_AUTHORIZATION=f"Basic {creds}",
        )
        self.assertTrue(pipedrive_service.verify_pipedrive_webhook_request(request, self.integration))

    @override_settings(DEBUG=False)
    def test_rejects_wrong_secret(self):
        factory = APIRequestFactory()
        request = factory.post("/webhook/", {}, HTTP_X_PIPEDRIVE_WEBHOOK_SECRET="wrong")
        self.assertFalse(pipedrive_service.verify_pipedrive_webhook_request(request, self.integration))


class SalesforceOrgVerificationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="sf@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="SF WS")
        connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='salesforce',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'enc'},
            config={'salesforce_org_id': '00Dexpected'},
            created_by=self.user,
        )
        self.integration = SalesforceOAuthAdapter(connection)

    def test_extract_org_ids(self):
        xml = """<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
  xmlns:out="http://soap.sforce.com/2005/09/outbound">
  <soapenv:Body>
    <out:notifications>
      <out:Notification>
        <out:OrganizationId>00Dxx0000000001</out:OrganizationId>
      </out:Notification>
    </out:notifications>
  </soapenv:Body>
</soapenv:Envelope>"""
        self.assertEqual(
            salesforce_service.extract_outbound_org_ids(xml),
            {"00Dxx0000000001"},
        )

    @override_settings(DEBUG=False)
    def test_verify_org_mismatch(self):
        xml = """<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
  xmlns:out="http://soap.sforce.com/2005/09/outbound">
  <soapenv:Body>
    <out:notifications>
      <out:Notification>
        <out:OrganizationId>00Dwrong</out:OrganizationId>
      </out:Notification>
    </out:notifications>
  </soapenv:Body>
</soapenv:Envelope>"""
        self.assertFalse(salesforce_service.verify_salesforce_webhook_org(self.workspace, xml))


class ZohoWebhookVerificationTests(TestCase):
    @override_settings(DEBUG=False, ZOHO_CRM_WEBHOOK_TOKEN='zoho-secret')
    def test_accepts_matching_token_query_param(self):
        factory = APIRequestFactory()
        request = factory.post('/webhook/?token=zoho-secret', {}, format='json')
        self.assertTrue(zohocrmservice.verify_zoho_webhook_request(request))

    @override_settings(DEBUG=False, ZOHO_CRM_WEBHOOK_TOKEN='zoho-secret')
    def test_rejects_mismatched_token(self):
        factory = APIRequestFactory()
        request = factory.post('/webhook/?token=wrong', {}, format='json')
        self.assertFalse(zohocrmservice.verify_zoho_webhook_request(request))

    @override_settings(DEBUG=False, ZOHO_CRM_WEBHOOK_TOKEN='')
    def test_rejects_when_token_missing_in_production(self):
        factory = APIRequestFactory()
        request = factory.post('/webhook/', {}, format='json')
        self.assertFalse(zohocrmservice.verify_zoho_webhook_request(request))

    @override_settings(DEBUG=True, ZOHO_CRM_WEBHOOK_TOKEN='')
    def test_allows_without_token_in_debug(self):
        factory = APIRequestFactory()
        request = factory.post('/webhook/', {}, format='json')
        self.assertTrue(zohocrmservice.verify_zoho_webhook_request(request))
