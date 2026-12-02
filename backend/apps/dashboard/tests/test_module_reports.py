"""Dashboard module report aggregation tests."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.dashboard.api.reports.demo_bookings import get_demo_bookings_report_data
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

    def test_demo_bookings_report_aggregates_without_iterator(self):
        now = timezone.now()
        DemoBooking.objects.create(
            workspace=self.workspace,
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
