"""Cross-module RBAC matrix for core roles."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class RbacRoleMatrixTests(TestCase):
    def setUp(self):
        self.roles = {}
        for role in ('admin', 'viewer', 'sales_rep', 'finance', 'event_manager'):
            user = User.objects.create_user(
                email=f'matrix-{role}@example.com',
                password='testpass123',
            )
            self.roles[role] = user

        self.workspace = Workspace.objects.create(name='RBAC Matrix Workspace')
        for role, user in self.roles.items():
            WorkspaceMembership.objects.create(
                workspace=self.workspace,
                user=user,
                role=role,
                is_active=True,
            )
        self.client = APIClient()
        self.wid = str(self.workspace.id)

    def test_leads_report_readable_by_every_role(self):
        # Viewers (and the legacy finance role, now a viewer) can read everything.
        url = f'/api/v1/{self.wid}/dashboard/reports/leads/'
        for role in ('sales_rep', 'finance', 'viewer'):
            self.client.force_authenticate(user=self.roles[role])
            self.assertEqual(self.client.get(url).status_code, status.HTTP_200_OK, role)

    def test_manager_can_list_tasks_viewer_cannot_create(self):
        task_url = f'/api/v1/{self.wid}/tasks/'
        self.client.force_authenticate(user=self.roles['event_manager'])
        self.assertEqual(self.client.get(task_url).status_code, status.HTTP_200_OK)

        self.client.force_authenticate(user=self.roles['viewer'])
        self.assertEqual(
            self.client.post(
                task_url,
                {
                    'title': 'Nope',
                    'status': 'todo',
                    'priority': 'medium',
                    'module_type': 'lead',
                    'module_id': '00000000-0000-0000-0000-000000000001',
                },
                format='json',
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_viewer_cannot_create_tag_admin_can(self):
        url = f'/api/v1/{self.wid}/tags/'
        self.client.force_authenticate(user=self.roles['viewer'])
        tag = {'title': 'VIP', 'color': '#EF4444'}  # the app always sends a colour
        self.assertEqual(
            self.client.post(url, tag, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.roles['admin'])
        self.assertEqual(
            self.client.post(url, tag, format='json').status_code,
            status.HTTP_201_CREATED,
        )

    def test_viewer_can_list_tags(self):
        self.client.force_authenticate(user=self.roles['viewer'])
        response = self.client.get(f'/api/v1/{self.wid}/tags/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
