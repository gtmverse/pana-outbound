"""API tests for lead sub-resource RBAC."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models.activity import LeadActivity
from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadSubresourcePermissionApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='sub-lead-admin@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='sub-lead-viewer@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Lead Sub RBAC')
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
            primary_email='sub@example.com',
            full_name='Sub Lead',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            first_name='Sub',
            last_name='Lead',
            captured_by=self.admin,
        )
        self.client = APIClient()

    def test_viewer_can_view_lead_activity_log(self):
        # Viewers can read everything; enriching (a change) stays blocked below.
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(
            f'/api/v1/{self.workspace.id}/leads/{self.lead.id}/activity-log/',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_admin_can_view_lead_activity_log(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(
            f'/api/v1/{self.workspace.id}/leads/{self.lead.id}/activity-log/',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_activity_log_keeps_created_when_other_activity_exists(self):
        LeadActivity.objects.create(
            lead=self.lead,
            action='form_auto_reply_email_sent',
            details='Form auto-reply sent',
            changes={'subject': 'Hello'},
        )
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(
            f'/api/v1/{self.workspace.id}/leads/{self.lead.id}/activity-log/',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        actions = [row['action'] for row in response.data]
        self.assertIn('lead_created', actions)
        self.assertIn('form_auto_reply_email_sent', actions)
        email_row = next(
            row for row in response.data if row['action'] == 'form_auto_reply_email_sent'
        )
        self.assertEqual(email_row['changes']['subject'], {'old': None, 'new': 'Hello'})

    def test_viewer_cannot_enrich_lead(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            f'/api/v1/{self.workspace.id}/leads/enrich/',
            {'email': 'sub@example.com'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_viewer_cannot_enrich_existing_lead(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            f'/api/v1/{self.workspace.id}/leads/{self.lead.id}/enrich/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
