"""API tests for expense sub-resource RBAC."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.expenses.models import ExpenseCategory
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ExpenseSubresourcePermissionApiTests(TestCase):
    def setUp(self):
        self.finance = User.objects.create_user(
            email='sub-finance@example.com',
            password='testpass123',
        )
        self.viewer = User.objects.create_user(
            email='sub-viewer@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Expense Sub RBAC')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.finance,
            role='finance',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.viewer,
            role='viewer',
            is_active=True,
        )
        self.category = ExpenseCategory.objects.create(
            workspace=self.workspace,
            name='Travel',
        )
        self.client = APIClient()
        self.base = f'/api/v1/{self.workspace.id}/expenses/categories/'

    def test_finance_can_list_expense_categories(self):
        self.client.force_authenticate(user=self.finance)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_viewer_cannot_create_expense_category(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.post(
            self.base,
            {'name': 'Blocked category'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_viewer_cannot_download_expense_report_pdf(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(
            f'/api/v1/{self.workspace.id}/expenses/report/pdf/',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
