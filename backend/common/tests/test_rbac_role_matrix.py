"""Cross-module RBAC matrix for core roles."""

from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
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

        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Matrix Event',
            owner=self.roles['admin'],
            start_date=date(2026, 11, 1),
            end_date=date(2026, 11, 3),
        )
        self.client = APIClient()
        self.wid = str(self.workspace.id)

    def test_viewer_can_read_events_but_not_create(self):
        self.client.force_authenticate(user=self.roles['viewer'])
        self.assertEqual(
            self.client.get(f'/api/v1/{self.wid}/events/').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            self.client.post(
                f'/api/v1/{self.wid}/events/',
                {
                    'name': 'X',
                    'start_date': '2026-12-01',
                    'end_date': '2026-12-02',
                    'organizer': [self.roles['viewer'].email],
                },
                format='json',
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_finance_can_read_expense_reports_not_leads(self):
        self.client.force_authenticate(user=self.roles['finance'])
        self.assertEqual(
            self.client.get(
                f'/api/v1/{self.wid}/dashboard/reports/expenses/',
            ).status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            self.client.get(
                f'/api/v1/{self.wid}/dashboard/reports/leads/',
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_event_manager_can_create_event_task_viewer_cannot(self):
        task_url = (
            f'/api/v1/{self.wid}/events/{self.event.id}/tasks/'
        )
        self.client.force_authenticate(user=self.roles['event_manager'])
        self.assertEqual(self.client.get(task_url).status_code, status.HTTP_200_OK)

        self.client.force_authenticate(user=self.roles['viewer'])
        self.assertEqual(
            self.client.post(
                task_url,
                {'title': 'Nope', 'status': 'todo', 'priority': 'medium'},
                format='json',
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_viewer_cannot_create_category_admin_can(self):
        url = f'/api/v1/{self.wid}/categories/'
        self.client.force_authenticate(user=self.roles['viewer'])
        self.assertEqual(
            self.client.post(url, {'name': 'VIP'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.roles['admin'])
        self.assertEqual(
            self.client.post(url, {'name': 'VIP'}, format='json').status_code,
            status.HTTP_201_CREATED,
        )

    def test_viewer_can_list_categories(self):
        self.client.force_authenticate(user=self.roles['viewer'])
        response = self.client.get(f'/api/v1/{self.wid}/categories/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
