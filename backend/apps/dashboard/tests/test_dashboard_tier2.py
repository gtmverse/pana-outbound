"""Dashboard bootstrap Tier 2 aggregation tests."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.dashboard.services.dashboard_data import (
    build_charts_payload,
    build_kpis_payload,
)
from apps.leads.models import DemoBooking, Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DashboardTier2AggregationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="dashboard-tier2@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Tier2 WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        today = timezone.localdate()
        self.start = today - timedelta(days=29)
        self.end = today
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _lead(self, *, status="new", source="manual"):
        person = Person.objects.create(
            primary_email=f"{status}-{source}@example.com",
            full_name="Tier2 Lead",
        )
        return Lead.objects.create(
            workspace=self.workspace,
            person=person,
            status=status,
            source=source,
            first_name="Tier2",
            last_name="Lead",
            captured_by=self.user,
            captured_at=timezone.now(),
        )

    def test_kpis_include_funnel_fields(self):
        self._lead(status="qualified")
        self._lead(status="won")

        kpis = build_kpis_payload(
            self.workspace.id,
            self.start,
            self.end,
        )

        self.assertEqual(kpis["qualified"], 1)
        self.assertEqual(kpis["won"], 1)
        self.assertEqual(kpis["win_rate_percent"], 50)

    def test_demo_bookings_use_demo_booking_model(self):
        now = timezone.now()
        DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Demo Person",
            lead_email="demo@example.com",
            start_time=now,
            end_time=now + timedelta(hours=1),
            status="scheduled",
            source="manual",
        )
        self._lead(source="demo_booking")

        kpis = build_kpis_payload(
            self.workspace.id,
            self.start,
            self.end,
        )

        self.assertEqual(kpis["demo_bookings"], 1)
        self.assertEqual(kpis["demo_leads_captured"], 1)

    def test_future_demo_created_in_period_is_counted(self):
        """A demo scheduled tomorrow still counts if it was booked in-period."""
        now = timezone.now()
        future = now + timedelta(days=1)
        DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Today Demo",
            lead_email="today@example.com",
            start_time=now,
            end_time=now + timedelta(hours=1),
            status="scheduled",
            source="manual",
        )
        DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Tomorrow Demo",
            lead_email="tomorrow@example.com",
            start_time=future,
            end_time=future + timedelta(hours=1),
            status="scheduled",
            source="manual",
        )

        kpis = build_kpis_payload(
            self.workspace.id,
            self.start,
            self.end,
        )
        charts = build_charts_payload(
            self.workspace.id,
            self.start,
            self.end,
        )

        self.assertEqual(kpis["demo_bookings"], 2)
        self.assertEqual(sum(charts["engagement"]["daily_demos"]), 2)

    def test_bootstrap_api_exposes_tier2_fields(self):
        self._lead(status="qualified")
        url = f"/api/v1/{self.workspace.id}/dashboard/bootstrap/"
        resp = self.client.get(
            url,
            {
                "start": self.start.isoformat(),
                "end": self.end.isoformat(),
            },
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("qualified", resp.data["kpis"])
        self.assertIn("secondary", resp.data)
        secondary = resp.data["secondary"]
        self.assertIn("lead_status", secondary["breakdowns"])
        self.assertIn("conversion_rate_percent", secondary["demos"]["kpis"])

    def test_secondary_payload_includes_lead_buckets(self):
        from apps.dashboard.services.dashboard_data import build_secondary_payload

        self._lead(status="qualified", source="manual")
        self._lead(status="won", source="csv")

        secondary = build_secondary_payload(
            self.workspace.id,
            self.start,
            self.end,
        )

        status_keys = {row["key"] for row in secondary["breakdowns"]["lead_status"]}
        source_keys = {row["key"] for row in secondary["breakdowns"]["lead_source"]}
        self.assertIn("qualified", status_keys)
        self.assertIn("won", status_keys)
        self.assertIn("manual", source_keys)
        self.assertIn("csv", source_keys)


class DashboardPctChangeTests(TestCase):
    def test_zero_change_is_neutral_percent(self):
        from apps.dashboard.services.dashboard_data import _pct_change

        self.assertEqual(_pct_change(24, 24), "0%")

    def test_small_base_shows_absolute_delta(self):
        from apps.dashboard.services.dashboard_data import _pct_change

        self.assertEqual(_pct_change(8, 1), "+7")

    def test_large_base_shows_percent(self):
        from apps.dashboard.services.dashboard_data import _pct_change

        self.assertEqual(_pct_change(24, 70), "-65.7%")

    def test_no_prior_data_is_new(self):
        from apps.dashboard.services.dashboard_data import _pct_change

        self.assertEqual(_pct_change(8, 0), "New")
        self.assertEqual(_pct_change(0, 0), "—")
