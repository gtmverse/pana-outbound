"""Tests for event objectives and key results."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIRequestFactory

from apps.events.api.serializers import EventSerializer
from apps.events.services.event_goals import (
    normalize_event_goals,
    validate_event_goals,
)
from apps.workspaces.models import Workspace

User = get_user_model()


class EventGoalsServiceTests(TestCase):
    def test_normalize_empty(self):
        self.assertEqual(normalize_event_goals(None), {})
        self.assertEqual(normalize_event_goals({}), {})

    def test_normalize_valid_goals(self):
        raw = {
            "demand_generation": ["generate_leads", "generate_mqls"],
            "brand_awareness": ["drive_website_traffic"],
        }
        result = normalize_event_goals(raw)
        self.assertEqual(
            result,
            {
                "demand_generation": ["generate_leads", "generate_mqls"],
                "brand_awareness": ["drive_website_traffic"],
            },
        )

    def test_normalize_strips_unknown(self):
        raw = {
            "demand_generation": ["generate_leads", "invalid_kr"],
            "unknown_objective": ["generate_leads"],
        }
        result = normalize_event_goals(raw)
        self.assertEqual(result, {"demand_generation": ["generate_leads"]})

    def test_validate_rejects_unknown_key_result(self):
        with self.assertRaises(Exception):
            validate_event_goals(
                {"demand_generation": ["generate_leads", "upsell_revenue"]}
            )

    def test_validate_rejects_non_list(self):
        with self.assertRaises(Exception):
            validate_event_goals({"demand_generation": "generate_leads"})


class EventSerializerGoalsTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Goals WS")
        self.user = User.objects.create_user(email="goals@test.com", password="x")
        self.factory = APIRequestFactory()

    def _serializer(self, data, instance=None):
        request = self.factory.post("/")
        request.user = self.user
        return EventSerializer(
            instance=instance,
            data=data,
            partial=instance is not None,
            context={
                "request": request,
                "view": type("V", (), {"kwargs": {"workspace_id": str(self.workspace.id)}})(),
            },
        )

    def test_create_accepts_event_goals(self):
        serializer = self._serializer(
            {
                "name": "Pipeline Summit",
                "workspace": self.workspace.id,
                "event_goals": {
                    "demand_generation": ["generate_leads", "pipeline_creation"],
                    "product_marketing": ["feature_adoption"],
                },
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        goals = serializer.validated_data["event_goals"]
        self.assertEqual(
            goals["demand_generation"],
            ["generate_leads", "pipeline_creation"],
        )

    def test_create_rejects_invalid_key_result(self):
        serializer = self._serializer(
            {
                "name": "Bad Goals",
                "workspace": self.workspace.id,
                "event_goals": {
                    "demand_generation": ["upsell_revenue"],
                },
            }
        )
        self.assertFalse(serializer.is_valid())
        self.assertIn("event_goals", serializer.errors)
