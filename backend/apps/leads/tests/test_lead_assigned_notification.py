"""Tests for lead.assigned in-app notifications."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadAssignedNotificationTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
            name='Admin User',
        )
        self.assignee = User.objects.create_user(
            email='rep@example.com',
            password='testpass123',
            name='Sales Rep',
        )
        self.workspace = Workspace.objects.create(name='Notify Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role='admin',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.assignee,
            role='member',
            is_active=True,
        )
        person = Person.objects.create(
            primary_email='lead@example.com',
            full_name='Taylor Lead',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            first_name='Taylor',
            last_name='Lead',
            email='lead@example.com',
            display_name='Taylor Lead',
            captured_by=self.admin,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        self.detail_url = f'/api/v1/{self.workspace.id}/leads/{self.lead.id}/'

    @patch('apps.leads.views._emit_lead_assigned_notification')
    def test_patch_assignee_emits_notification_for_workspace(self, mock_emit):
        response = self.client.patch(
            self.detail_url,
            {'assigned_to_id': str(self.assignee.id)},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_emit.assert_called_once()
        kwargs = mock_emit.call_args.kwargs
        self.assertEqual(str(kwargs['workspace_id']), str(self.workspace.id))
        self.assertEqual(str(kwargs['assigned_to_id']), str(self.assignee.id))
        self.assertEqual(str(kwargs['actor_id']), str(self.admin.id))

    @patch('apps.leads.views._emit_lead_assigned_notification')
    def test_patch_same_assignee_does_not_emit(self, mock_emit):
        self.lead.assigned_to = self.assignee
        self.lead.save(update_fields=['assigned_to'])

        response = self.client.patch(
            self.detail_url,
            {'assigned_to_id': str(self.assignee.id)},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_emit.assert_not_called()

    @patch('apps.leads.views._emit_lead_assigned_notification')
    def test_create_with_assignee_emits_notification(self, mock_emit):
        response = self.client.post(
            f'/api/v1/{self.workspace.id}/leads/',
            {
                'email': 'new-lead@example.com',
                'first_name': 'New',
                'last_name': 'Lead',
                'company': 'Acme',
                'assigned_to_id': str(self.assignee.id),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        mock_emit.assert_called_once()
        kwargs = mock_emit.call_args.kwargs
        self.assertEqual(str(kwargs['workspace_id']), str(self.workspace.id))
        self.assertEqual(str(kwargs['assigned_to_id']), str(self.assignee.id))
