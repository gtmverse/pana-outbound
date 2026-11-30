"""Person detail API must not expose persons outside the workspace."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PersonDetailScopingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='member@example.com',
            password='testpass123',
        )
        self.workspace_a = Workspace.objects.create(name='Workspace A')
        self.workspace_b = Workspace.objects.create(name='Workspace B')
        WorkspaceMembership.objects.create(
            workspace=self.workspace_a,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.person_in_b = Person.objects.create(
            primary_email='other@example.com',
            full_name='Other Tenant Person',
        )
        Lead.objects.create(
            workspace=self.workspace_b,
            person=self.person_in_b,
            first_name='Other',
            last_name='Person',
            email='other@example.com',
            source='manual',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_cannot_retrieve_person_from_other_workspace(self):
        url = (
            f'/api/v1/{self.workspace_a.id}/leads/persons/'
            f'{self.person_in_b.id}/'
        )
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
