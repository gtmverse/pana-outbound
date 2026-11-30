"""Tests for sponsored-event company participation."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIRequestFactory

from apps.events.api.serializers import EventSerializer
from apps.events.models.event import Event
from apps.events.services.company_participation import (
    active_participation_modes,
    normalize_company_participation,
    validate_company_participation_for_event,
)
from apps.workspaces.models import Workspace

User = get_user_model()


class CompanyParticipationServiceTests(TestCase):
    def test_normalize_defaults(self):
        result = normalize_company_participation(None)
        self.assertFalse(result["attend"])
        self.assertEqual(result["sponsor_tier"], "")
        self.assertEqual(result["session_date"], "")
        self.assertEqual(result["session_time"], "")
        self.assertEqual(result["session_location"], "")

    def test_normalize_trims_text_fields(self):
        result = normalize_company_participation(
            {
                "session_title": "Keynote ",
                "session_date": "2026-09-15 ",
                "session_time": "10:30 ",
                "session_location": "Hall A ",
            }
        )
        self.assertEqual(result["session_title"], "Keynote")
        self.assertEqual(result["session_date"], "2026-09-15")
        self.assertEqual(result["session_time"], "10:30")
        self.assertEqual(result["session_location"], "Hall A")

    def test_active_modes(self):
        participation = {
            "attend": True,
            "sponsor_exhibit": True,
            "speak": False,
        }
        self.assertEqual(
            active_participation_modes(participation),
            ["attend", "sponsor_exhibit"],
        )

    def test_empty_sponsored_normalizes(self):
        result = validate_company_participation_for_event({}, is_sponsored=True)
        self.assertFalse(result["attend"])
        self.assertFalse(result["sponsor_exhibit"])

    def test_clears_for_owned(self):
        result = validate_company_participation_for_event(
            {"attend": True},
            is_sponsored=False,
        )
        self.assertEqual(result, {})


class EventSerializerParticipationTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Participation WS")
        self.user = User.objects.create_user(email="participation@test.com", password="x")
        self.factory = APIRequestFactory()

    def _serializer(self, data, instance=None):
        request = self.factory.post("/")
        request.user = self.user
        return EventSerializer(
            instance=instance,
            data=data,
            partial=instance is not None,
            context={"request": request, "view": type("V", (), {"kwargs": {"workspace_id": str(self.workspace.id)}})()},
        )

    def test_sponsored_create_allows_empty_participation(self):
        serializer = self._serializer(
            {
                "name": "SaaS Expo",
                "workspace": self.workspace.id,
                "custom_fields_data": {"event_participation": "sponsored"},
                "company_participation": {
                    "attend": False,
                    "sponsor_exhibit": False,
                    "speak": False,
                },
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        participation = serializer.validated_data["company_participation"]
        self.assertFalse(participation["attend"])

    def test_sponsored_create_accepts_modes(self):
        serializer = self._serializer(
            {
                "name": "SaaS Expo",
                "workspace": self.workspace.id,
                "custom_fields_data": {"event_participation": "sponsored"},
                "company_participation": {
                    "attend": False,
                    "sponsor_exhibit": True,
                    "speak": True,
                    "sponsor_tier": "Gold",
                    "session_title": "Keynote",
                },
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        participation = serializer.validated_data["company_participation"]
        self.assertTrue(participation["sponsor_exhibit"])
        self.assertEqual(participation["sponsor_tier"], "Gold")

    def test_owned_create_clears_participation(self):
        serializer = self._serializer(
            {
                "name": "Owned Meetup",
                "workspace": self.workspace.id,
                "custom_fields_data": {"event_participation": "owned"},
                "company_participation": {
                    "attend": True,
                    "sponsor_exhibit": True,
                    "speak": True,
                },
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(serializer.validated_data["company_participation"], {})

    def test_patch_owned_event_clears_stored_participation(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Was sponsored",
            owner=self.user,
            custom_fields_data={"event_participation": "sponsored"},
            company_participation={"attend": True, "sponsor_exhibit": False, "speak": False},
        )
        serializer = self._serializer(
            {
                "custom_fields_data": {"event_participation": "owned"},
            },
            instance=event,
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(serializer.validated_data["company_participation"], {})

    def test_partial_patch_without_participation_skips_mode_requirement(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Sponsored expo",
            owner=self.user,
            custom_fields_data={"event_participation": "sponsored"},
            company_participation={
                "attend": False,
                "sponsor_exhibit": False,
                "speak": False,
            },
        )
        serializer = self._serializer(
            {"venue_name": "Hall A"},
            instance=event,
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertNotIn("company_participation", serializer.validated_data)

    def test_partial_patch_can_clear_participation(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Sponsored expo",
            owner=self.user,
            custom_fields_data={"event_participation": "sponsored"},
            company_participation={"attend": True, "sponsor_exhibit": False, "speak": False},
        )
        serializer = self._serializer(
            {
                "company_participation": {
                    "attend": False,
                    "sponsor_exhibit": False,
                    "speak": False,
                },
            },
            instance=event,
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertFalse(serializer.validated_data["company_participation"]["attend"])
