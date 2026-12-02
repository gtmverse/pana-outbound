"""API tests for workspace task RBAC (event_scoped.tasks permissions)."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class WorkspaceTaskPermissionApiTests(TestCase):
    def setUp(self):
        self.manager = User.objects.create_user(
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
            user=self.manager,
            role='event_manager',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.viewer,
            role='viewer',
            is_active=True,
        )
        self.client = APIClient()
        self.base = f'/api/v1/{self.workspace.id}/tasks/'

    def test_viewer_cannot_create_task(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            self.base,
            {
                'title': 'Blocked task',
                'status': 'todo',
                'priority': 'medium',
                'module_type': 'lead',
                'module_id': '00000000-0000-0000-0000-000000000001',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_manager_can_list_tasks(self):
        self.client.force_authenticate(user=self.manager)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
