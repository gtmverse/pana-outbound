"""Tests for built-in form templates and event provisioning."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.forms.models import Form, FormModule, FormStatus
from apps.forms.services.form_templates import (
    create_form_from_template,
    provision_registration_form_for_event,
    template_key_for_owned_event,
)
from apps.types.models import EventType
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class FormTemplateServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="form-templates@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Template WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.meetup_type = EventType.objects.create(
            workspace=self.workspace,
            name="Meetup",
            metadata={"ownership": "owned", "format_key": "meetup"},
            is_system_default=True,
        )
        self.full_type = EventType.objects.create(
            workspace=self.workspace,
            name="Full Event",
            metadata={"ownership": "owned", "format_key": "full_event"},
            is_system_default=True,
        )

    def test_create_form_from_template_has_auto_convert_and_mapping(self):
        form = create_form_from_template(
            self.workspace,
            "event_registration_full",
            created_by=self.user,
        )
        self.assertEqual(form.module, FormModule.LEADS)
        self.assertEqual(form.status, FormStatus.PUBLISHED)
        self.assertTrue(form.settings.get("auto_convert_to_lead"))
        self.assertEqual(form.settings.get("registration_mode"), "open")
        self.assertIn("f_email", form.lead_mapping)
        self.assertEqual(form.lead_mapping["f_email"], "email")

    def test_template_key_for_meetup_defaults_to_approval(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Dinner",
            owner=self.user,
            event_type=self.meetup_type,
            custom_fields_data={"event_participation": "owned"},
        )
        self.assertEqual(template_key_for_owned_event(event), "meetup_rsvp_approval")

    def test_provision_skips_sponsored_events(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Trade Show",
            owner=self.user,
            event_type=self.full_type,
            custom_fields_data={"event_participation": "sponsored"},
        )
        self.assertIsNone(
            provision_registration_form_for_event(event, created_by=self.user)
        )

    def test_provision_creates_published_form_for_owned_full_event(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            event_type=self.full_type,
            custom_fields_data={"event_participation": "owned"},
        )
        form = provision_registration_form_for_event(event, created_by=self.user)
        self.assertIsNotNone(form)
        self.assertEqual(form.settings.get("default_event_id"), str(event.id))
        self.assertIn("Registration", form.name)
        self.assertEqual(form.settings.get("form_template_key"), "event_registration_full")


class FormTemplateApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="form-template-api@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Template API WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)

    def test_list_templates(self):
        url = f"/api/v1/{self.workspace.id}/forms/templates/"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        keys = {row["key"] for row in resp.data["templates"]}
        self.assertIn("event_registration_full", keys)
        self.assertIn("meetup_rsvp_approval", keys)

    def test_create_from_template(self):
        url = f"/api/v1/{self.workspace.id}/forms/from-template/"
        resp = self.client.post(
            url,
            {"template_key": "meetup_rsvp"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        form = Form.objects.get(id=resp.data["id"])
        self.assertEqual(form.settings.get("form_template_key"), "meetup_rsvp")
        self.assertTrue(form.settings.get("auto_convert_to_lead"))
