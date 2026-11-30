"""API tests for event-scoped task RBAC."""

from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventScopedTaskPermissionApiTests(TestCase):
    def setUp(self):
        self.event_manager = User.objects.create_user(
            email='task-mgr@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='task-viewer@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Task RBAC Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.event_manager,
            role='event_manager',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.viewer,
            role='viewer',
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Task Event',
            owner=self.event_manager,
            start_date=date(2026, 9, 1),
            end_date=date(2026, 9, 3),
        )
        self.client = APIClient()
        self.base = (
            f'/api/v1/{self.workspace.id}/events/{self.event.id}/tasks/'
        )

    def test_viewer_cannot_create_event_task(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            self.base,
            {
                'title': 'Blocked task',
                'status': 'todo',
                'priority': 'medium',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_event_manager_can_list_event_tasks(self):
        self.client.force_authenticate(user=self.event_manager)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
