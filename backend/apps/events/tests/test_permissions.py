"""API tests for event module RBAC."""

from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventModulePermissionApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='event-admin@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='event-viewer@example.com',
            password='testpass123',
        )
        self.sales_rep = User.objects.create_user(
            email='event-rep@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Event RBAC Workspace')
        for user, role in (
            (self.admin, 'admin'),
            (self.viewer, 'viewer'),
            (self.sales_rep, 'sales_rep'),
        ):
            WorkspaceMembership.objects.create(
                workspace=self.workspace,
                user=user,
                role=role,
                is_active=True,
            )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Conference',
            owner=self.admin,
            start_date=date(2026, 6, 10),
            end_date=date(2026, 6, 12),
        )
        self.client = APIClient()
        self.base = f'/api/v1/{self.workspace.id}/events/'

    def test_viewer_can_list_events(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_viewer_cannot_create_event(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            self.base,
            {
                'name': 'Blocked event',
                'start_date': '2026-07-01',
                'end_date': '2026-07-02',
                'organizer': [self.viewer.email],
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_sales_rep_cannot_delete_event(self):
        self.client.force_authenticate(user=self.sales_rep)
        response = self.client.delete(f'{self.base}{self.event.id}/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_delete_event(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.delete(f'{self.base}{self.event.id}/')
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
