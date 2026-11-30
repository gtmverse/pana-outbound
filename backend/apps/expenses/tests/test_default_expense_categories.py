"""Tests for default expense categories and budget allocation UUID keys."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.expenses.models import Budget, Expense, ExpenseCategory
from apps.expenses.models.expense import ExpenseStatus
from apps.expenses.services.budget_category_allocations import (
    normalize_category_allocations,
)
from apps.expenses.services.budget_category_variance import get_budget_category_variance
from apps.expenses.services.default_expense_categories import (
    DEFAULT_EXPENSE_CATEGORIES,
    ensure_default_expense_categories,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DefaultExpenseCategoryTests(TestCase):
    def test_workspace_create_seeds_default_categories(self):
        workspace = Workspace.objects.create(name="Cat Seed WS")
        names = set(
            ExpenseCategory.objects.filter(workspace=workspace).values_list(
                "name", flat=True
            )
        )
        expected = {spec["name"] for spec in DEFAULT_EXPENSE_CATEGORIES}
        self.assertTrue(expected.issubset(names))
        self.assertTrue(
            ExpenseCategory.objects.filter(
                workspace=workspace, is_default=True
            ).count()
            >= len(DEFAULT_EXPENSE_CATEGORIES)
        )

    def test_ensure_default_is_idempotent(self):
        workspace = Workspace.objects.create(name="Idempotent WS")
        ensure_default_expense_categories(workspace)
        first = ExpenseCategory.objects.filter(workspace=workspace).count()
        ensure_default_expense_categories(workspace)
        second = ExpenseCategory.objects.filter(workspace=workspace).count()
        self.assertEqual(first, second)


class ExpenseCategoryCreateApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="cat-api@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="Cat API WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        ExpenseCategory.objects.create(
            workspace=self.workspace,
            name="Posters",
            color="#EF4444",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/expenses/categories/"

    def test_duplicate_name_returns_400(self):
        response = self.client.post(
            self.url,
            {"name": "Posters", "color": "#22C55E"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("name", response.data)
        self.assertIn("already exists", str(response.data["name"]).lower())

    def test_duplicate_name_case_insensitive(self):
        response = self.client.post(
            self.url,
            {"name": "posters", "color": "#22C55E"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class BudgetCategoryAllocationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="budget-cat@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="Budget Cat WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        ensure_default_expense_categories(self.workspace)
        self.travel = ExpenseCategory.objects.get(
            workspace=self.workspace, name="Travel"
        )
        self.food = ExpenseCategory.objects.get(
            workspace=self.workspace, name="Food & Beverage"
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.budget = Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget=Decimal("10000.00"),
            currency="USD",
            category_allocations={},
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_normalize_maps_legacy_names_to_uuids(self):
        normalized = normalize_category_allocations(
            self.workspace,
            {"Catering": 3000, "Travel": 2000},
        )
        self.assertEqual(normalized[str(self.food.id)], 3000.0)
        self.assertEqual(normalized[str(self.travel.id)], 2000.0)
        self.assertEqual(len(normalized), 2)

    def test_api_accepts_name_keys_and_stores_uuids(self):
        url = f"/api/v1/{self.workspace.id}/expenses/budgets/{self.budget.id}/"
        response = self.client.patch(
            url,
            {"category_allocations": {"Travel": 4500, "Catering": 1500}},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.budget.refresh_from_db()
        self.assertEqual(
            self.budget.category_allocations[str(self.travel.id)],
            4500.0,
        )
        self.assertEqual(
            self.budget.category_allocations[str(self.food.id)],
            1500.0,
        )
        self.assertIn("category_variance", response.data)

    def test_category_variance_compares_allocated_and_spent(self):
        self.budget.category_allocations = {
            str(self.travel.id): 5000,
            str(self.food.id): 2000,
        }
        self.budget.save(update_fields=["category_allocations"])

        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="Flights",
            amount=Decimal("1200.00"),
            currency="USD",
            amount_base=Decimal("1200.00"),
            base_currency_at_save="USD",
            category=self.travel,
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )

        variance = get_budget_category_variance(self.budget)
        by_id = {row["category_id"]: row for row in variance if row["category_id"]}
        self.assertEqual(by_id[str(self.travel.id)]["allocated"], 5000.0)
        self.assertEqual(by_id[str(self.travel.id)]["spent"], 1200.0)
        self.assertEqual(by_id[str(self.travel.id)]["remaining"], 3800.0)
        self.assertEqual(by_id[str(self.food.id)]["spent"], 0.0)
