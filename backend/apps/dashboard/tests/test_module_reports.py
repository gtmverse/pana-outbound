"""Dashboard module report aggregation tests."""

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.dashboard.api.reports.demo_bookings import get_demo_bookings_report_data
from apps.dashboard.api.reports.expenses import get_expenses_report_data
from apps.events.models import Event
from apps.expenses.models import Expense
from apps.expenses.models.expense import ExpenseStatus
from apps.leads.models import DemoBooking
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ModuleReportsAggregationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="module-reports@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Reports WS", currency="USD")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        today = timezone.localdate()
        self.start = (today - timedelta(days=29)).isoformat()
        self.end = today.isoformat()
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date=today,
            end_date=today,
        )

    def test_demo_bookings_report_aggregates_without_iterator(self):
        now = timezone.now()
        DemoBooking.objects.create(
            workspace=self.workspace,
            workspace_event=self.event,
            lead_name="Completed Demo",
            lead_email="completed@example.com",
            start_time=now,
            end_time=now + timedelta(hours=1),
            status="completed",
            source="manual",
            mode="virtual",
        )
        DemoBooking.objects.create(
            workspace=self.workspace,
            workspace_event=self.event,
            lead_name="No Show",
            lead_email="noshow@example.com",
            start_time=now,
            end_time=now + timedelta(hours=1),
            status="no-show",
            source="calendly",
            mode="google_meet",
        )

        data = get_demo_bookings_report_data(
            self.workspace.id,
            {"start": self.start, "end": self.end},
        )

        self.assertEqual(data["kpis"]["total"], 2)
        self.assertEqual(data["kpis"]["completed"], 1)
        self.assertEqual(data["kpis"]["no_show_count"], 1)
        self.assertEqual(len(data["breakdowns"]["by_status"]), 2)
        self.assertEqual(len(data["breakdowns"]["by_source"]), 2)
        self.assertTrue(data["series"])

    def test_expenses_report_aggregates_without_iterator(self):
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="Approved booth",
            amount=Decimal("1000"),
            currency="USD",
            amount_base=Decimal("1000"),
            exchange_rate=Decimal("1"),
            base_currency_at_save="USD",
            status=ExpenseStatus.APPROVED,
            spent_from=timezone.localdate(),
            created_by=self.user,
        )
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="Pending travel",
            amount=Decimal("500"),
            currency="USD",
            amount_base=Decimal("500"),
            exchange_rate=Decimal("1"),
            base_currency_at_save="USD",
            status=ExpenseStatus.PENDING,
            spent_from=timezone.localdate(),
            created_by=self.user,
        )

        data = get_expenses_report_data(
            self.workspace.id,
            {"start": self.start, "end": self.end},
        )

        self.assertEqual(data["kpis"]["total_count"], 2)
        self.assertEqual(data["kpis"]["total_spend"], 1500.0)
        self.assertEqual(data["kpis"]["approved_spend"], 1000.0)
        self.assertEqual(data["kpis"]["pending_count"], 1)
        self.assertEqual(len(data["breakdowns"]["by_status"]), 2)
        self.assertTrue(data["series"])
