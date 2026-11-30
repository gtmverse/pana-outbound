"""Tests for zoho-crm connector scaffold."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.integrations.providers.zoho_crm.provider import ZohoCrmConnector
from apps.integrations.providers.registry import get_registry
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ZohoCrmConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='zoho_crm@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='ZohoCrmConnector WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = ZohoCrmConnector()

    def test_manifest_registered(self):
        definition = get_registry().require('zoho-crm')
        self.assertEqual(definition.key, 'zoho-crm')
        self.assertEqual(definition.auth_type, 'oauth2')
