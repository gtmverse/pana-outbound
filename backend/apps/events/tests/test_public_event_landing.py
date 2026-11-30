"""Public event landing API."""
import pytest
from django.contrib.auth import get_user_model
from django.test import TestCase

pytestmark = pytest.mark.skip(
    reason="Landing DB columns need applied migrations; repo pytest uses --nomigrations.",
)
from rest_framework.test import APIClient

from apps.forms.models import Form, FormModule, FormStatus
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.events.models.event import Event

User = get_user_model()


class PublicEventLandingApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="landing@test.com", password="x",
        )
        self.workspace = Workspace.objects.create(name="Landing WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
        )
        self.fields = [
            {"id": "fe", "type": "email", "label": "Email", "required": True},
        ]
        self.form = Form.objects.create(
            workspace=self.workspace,
            name="RSVP",
            status=FormStatus.PUBLISHED,
            module=FormModule.EVENTS,
            fields=self.fields,
            created_by=self.user,
        )

    def test_view_count_increments_when_landing_enabled(self):
        self.event.landing_page = {
            "enabled": True,
            "registration_form_id": str(self.form.id),
            "welcome_message": "Hi!",
            "show_attendee_list": True,
            "show_view_count": True,
        }
        self.event.save()
        url = f"/api/public/events/{self.event.id}/"
        r = self.client.get(url)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["landing_enabled"])
        self.assertIsNotNone(r.data["registration_form"])
        self.event.refresh_from_db()
        self.assertEqual(self.event.landing_page_view_count, 1)

    def test_view_count_not_incremented_when_disabled(self):
        self.event.landing_page = {"enabled": False}
        self.event.save()
        url = f"/api/public/events/{self.event.id}/"
        r = self.client.get(url)
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["landing_enabled"])
        self.event.refresh_from_db()
        self.assertEqual(self.event.landing_page_view_count, 0)
