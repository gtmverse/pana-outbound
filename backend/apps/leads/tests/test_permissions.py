"""API tests for lead module RBAC."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadModulePermissionApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='viewer@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Lead RBAC Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role='admin',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.viewer,
            role='viewer',
            is_active=True,
        )
        person = Person.objects.create(
            primary_email='lead@example.com',
            full_name='Test Lead',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            first_name='Test',
            last_name='Lead',
            captured_by=self.admin,
        )
        self.client = APIClient()
        self.base = f'/api/v1/{self.workspace.id}/leads/'

    def test_viewer_can_list_leads(self):
        # Viewers see everything and change nothing (see test_viewer_cannot_delete_lead).
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_admin_can_list_leads(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_viewer_cannot_delete_lead(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.delete(f'{self.base}{self.lead.id}/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_viewer_cannot_bulk_delete_leads(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            f'{self.base}bulk-delete/',
            {'lead_ids': [str(self.lead.id)]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_viewer_cannot_bulk_assign_leads(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            f'{self.base}bulk-assign/',
            {'lead_ids': [str(self.lead.id)], 'assigned_to_id': str(self.admin.id)},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
