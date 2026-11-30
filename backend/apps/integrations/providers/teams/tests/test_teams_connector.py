"""Tests for teams connector scaffold."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.integrations.providers.teams.provider import TeamsConnector
from apps.integrations.providers.registry import get_registry
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class TeamsConnectorTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='teams@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='TeamsConnector WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = TeamsConnector()

    def test_manifest_registered(self):
        definition = get_registry().require('teams')
        self.assertEqual(definition.key, 'teams')
        self.assertEqual(definition.auth_type, 'oauth2')
