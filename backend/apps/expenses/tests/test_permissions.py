"""API tests for expense module RBAC."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.expenses.models import Expense
from apps.expenses.models.expense import ExpenseStatus
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ExpenseModulePermissionApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
        )
        self.sales_rep = User.objects.create_user(
            email='sales@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Expense RBAC Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role='admin',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.sales_rep,
            role='sales_rep',
            is_active=True,
        )
        self.expense = Expense.objects.create(
            workspace=self.workspace,
            name='Supplies',
            amount='50.00',
            currency='USD',
            status=ExpenseStatus.PENDING,
            created_by=self.sales_rep,
        )
        self.client = APIClient()
        self.base = f'/api/v1/{self.workspace.id}/expenses/items/'

    def test_sales_rep_can_create_but_not_delete_expense(self):
        self.client.force_authenticate(user=self.sales_rep)
        create_resp = self.client.post(
            self.base,
            {
                'name': 'Taxi',
                'amount': '25.00',
                'currency': 'USD',
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)

        delete_resp = self.client.delete(f'{self.base}{self.expense.id}/')
        self.assertEqual(delete_resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_sales_rep_cannot_bulk_approve(self):
        self.client.force_authenticate(user=self.sales_rep)
        response = self.client.post(
            f'/api/v1/{self.workspace.id}/expenses/bulk-approve/',
            {'expense_ids': [str(self.expense.id)]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
