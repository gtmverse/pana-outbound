"""Tests for Event.allocated_budget ↔ Budget 1:1 sync."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.expenses.models import Budget, Expense
from apps.expenses.models.expense import ExpenseStatus
from apps.expenses.services.event_budget_sync import (
    backfill_budgets_for_workspace,
    sync_budget_from_event,
    sync_event_from_budget,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventBudgetSyncUnitTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="budget-sync@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Budget Sync WS", currency="USD")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
            allocated_budget=Decimal("10000.00"),
            allocated_budget_currency="USD",
            allocated_budget_base=Decimal("10000.00"),
            allocated_budget_base_currency_at_save="USD",
        )

    def test_sync_budget_from_event_creates_budget(self):
        self.assertFalse(Budget.objects.filter(event=self.event).exists())
        budget = sync_budget_from_event(self.event, user=self.user)
        self.assertIsNotNone(budget)
        self.assertEqual(budget.total_budget, Decimal("10000.00"))
        self.assertEqual(budget.currency, "USD")
        self.assertEqual(budget.created_by_id, self.user.id)

    def test_sync_budget_from_event_updates_existing(self):
        sync_budget_from_event(self.event, user=self.user)
        self.event.allocated_budget = Decimal("15000.00")
        self.event.save(update_fields=["allocated_budget"])
        budget = sync_budget_from_event(self.event)
        self.assertEqual(Budget.objects.filter(event=self.event).count(), 1)
        self.assertEqual(budget.total_budget, Decimal("15000.00"))

    def test_sync_budget_skipped_when_zero_allocated_and_no_budget(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="No Budget",
            owner=self.user,
            allocated_budget=Decimal("0.00"),
        )
        self.assertIsNone(sync_budget_from_event(event))
        self.assertFalse(Budget.objects.filter(event=event).exists())

    def test_sync_event_from_budget_mirrors_amount(self):
        budget = Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget=Decimal("22000.00"),
            currency="USD",
            total_budget_base=Decimal("22000.00"),
            base_currency_at_save="USD",
        )
        sync_event_from_budget(budget)
        self.event.refresh_from_db()
        self.assertEqual(self.event.allocated_budget, Decimal("22000.00"))
        self.assertEqual(self.event.allocated_budget_currency, "USD")

    def test_backfill_creates_missing_only(self):
        Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget=Decimal("10000.00"),
            currency="USD",
        )
        other = Event.objects.create(
            workspace=self.workspace,
            name="Needs Budget",
            owner=self.user,
            allocated_budget=Decimal("5000.00"),
            allocated_budget_currency="USD",
        )
        result = backfill_budgets_for_workspace(self.workspace.id)
        self.assertEqual(result["created"], 1)
        self.assertEqual(result["skipped"], 1)
        self.assertTrue(Budget.objects.filter(event=other).exists())

    def test_created_budget_picks_up_existing_expense_spend(self):
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="Booth",
            amount=Decimal("500.00"),
            currency="USD",
            amount_base=Decimal("500.00"),
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )
        budget = sync_budget_from_event(self.event, user=self.user)
        budget.refresh_from_db()
        self.assertEqual(budget.total_spent, Decimal("500.00"))


class EventBudgetSyncApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="budget-sync-api@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Budget Sync API WS", currency="USD")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_create_event_with_budget_creates_budget_row(self):
        response = self.client.post(
            f"/api/v1/{self.workspace.id}/events/",
            {
                "name": "API Summit",
                "start_date": "2026-07-01",
                "end_date": "2026-07-02",
                "allocated_budget": "12500.00",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        event_id = response.data["id"]
        budget = Budget.objects.get(event_id=event_id)
        self.assertEqual(budget.total_budget, Decimal("12500.00"))
        self.assertEqual(
            float(response.data["effective_allocated_budget"]),
            12500.0,
        )

    def test_patch_event_budget_updates_budget_row(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Patch Summit",
            owner=self.user,
            allocated_budget=Decimal("1000.00"),
            allocated_budget_currency="USD",
        )
        sync_budget_from_event(event, user=self.user)

        response = self.client.patch(
            f"/api/v1/{self.workspace.id}/events/{event.id}/",
            {"allocated_budget": "2500.00"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        budget = Budget.objects.get(event=event)
        self.assertEqual(budget.total_budget, Decimal("2500.00"))

    def test_create_budget_mirrors_to_event(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Budget First",
            owner=self.user,
            allocated_budget=Decimal("0.00"),
        )
        response = self.client.post(
            f"/api/v1/{self.workspace.id}/expenses/budgets/",
            {
                "event": str(event.id),
                "total_budget": "8000.00",
                "currency": "USD",
                "title": "Booth budget",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        event.refresh_from_db()
        self.assertEqual(event.allocated_budget, Decimal("8000.00"))
        self.assertEqual(event.allocated_budget_currency, "USD")
