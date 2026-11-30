"""Events module report tests."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.dashboard.api.reports.events import get_events_report_data
from apps.events.models import Event
from apps.leads.models.lead import Lead
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventsReportCatalogFilterTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="events-report@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Events Report WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )

    def test_lead_count_excludes_crm_imported_sources(self):
        """Count filter must use leads__source (Event has no source field)."""
        from apps.leads.models.person import Person

        event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            status=Event.EventStatus.ACTIVE,
            start_date="2026-07-15",
        )
        capture_person = Person.objects.create(primary_email="capture@example.com")
        crm_person = Person.objects.create(primary_email="crm@example.com")
        Lead.objects.create(
            workspace=self.workspace,
            event=event,
            person=capture_person,
            email="capture@example.com",
            source="manual",
            status="new",
            captured_by=self.user,
        )
        Lead.objects.create(
            workspace=self.workspace,
            event=event,
            person=crm_person,
            email="crm@example.com",
            source="hubspot",
            status="new",
            captured_by=self.user,
        )

        data = get_events_report_data(
            self.workspace.id,
            {
                "start": "2026-07-06",
                "end": "2026-08-04",
                "segment": "active",
            },
        )

        self.assertEqual(data["kpis"]["total_events"], 1)
        self.assertEqual(data["kpis"]["total_leads"], 1)

    def test_includes_active_events_outside_selected_date_window(self):
        Event.objects.create(
            workspace=self.workspace,
            name="Future summit",
            owner=self.user,
            status=Event.EventStatus.ACTIVE,
            start_date="2027-02-27",
        )
        Event.objects.create(
            workspace=self.workspace,
            name="TBA event",
            owner=self.user,
            status=Event.EventStatus.ACTIVE,
            start_date=None,
        )

        data = get_events_report_data(
            self.workspace.id,
            {
                "start": "2026-06-09",
                "end": "2026-07-08",
                "segment": "active",
            },
        )

        self.assertEqual(data["kpis"]["total_events"], 2)
        self.assertEqual(data["kpis"]["active_count"], 2)

    def test_segment_active_excludes_completed_events(self):
        Event.objects.create(
            workspace=self.workspace,
            name="Done",
            owner=self.user,
            status=Event.EventStatus.COMPLETED,
            start_date="2026-06-15",
        )
        Event.objects.create(
            workspace=self.workspace,
            name="Upcoming",
            owner=self.user,
            status=Event.EventStatus.ACTIVE,
            start_date="2026-11-01",
        )

        data = get_events_report_data(
            self.workspace.id,
            {
                "start": "2026-06-09",
                "end": "2026-07-08",
                "segment": "active",
            },
        )

        self.assertEqual(data["kpis"]["total_events"], 1)
        self.assertEqual(data["kpis"]["active_count"], 1)
