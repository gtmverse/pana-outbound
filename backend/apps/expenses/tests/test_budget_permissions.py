"""API tests for budget module RBAC."""

from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.expenses.models import Budget
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class BudgetModulePermissionApiTests(TestCase):
    def setUp(self):
        self.finance = User.objects.create_user(
            email='finance@example.com',
            password='testpass123',
        )
        self.sales_rep = User.objects.create_user(
            email='budget-rep@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Budget RBAC Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.finance,
            role='finance',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.sales_rep,
            role='sales_rep',
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Budget Event',
            owner=self.finance,
            start_date=date(2026, 8, 1),
            end_date=date(2026, 8, 3),
        )
        self.budget = Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget='10000.00',
            currency='USD',
            created_by=self.finance,
        )
        self.client = APIClient()
        self.base = f'/api/v1/{self.workspace.id}/expenses/budgets/'

    def test_finance_can_list_budgets(self):
        self.client.force_authenticate(user=self.finance)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_sales_rep_cannot_list_budgets(self):
        self.client.force_authenticate(user=self.sales_rep)
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_sales_rep_cannot_bulk_delete_budgets(self):
        self.client.force_authenticate(user=self.sales_rep)
        response = self.client.post(
            f'{self.base}bulk-delete/',
            {'budget_ids': [str(self.budget.id)]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
