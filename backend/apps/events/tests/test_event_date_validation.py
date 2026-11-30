"""Event start/end date ordering validation."""

from datetime import date, time

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.api.serializers import EventSerializer, validate_event_datetime_order
from apps.events.models.event import Event
from apps.workspaces.models import Workspace, WorkspaceMembership
from rest_framework.exceptions import ValidationError

User = get_user_model()


class ValidateEventDatetimeOrderTests(TestCase):
    def test_rejects_end_date_before_start_date(self):
        with self.assertRaises(ValidationError) as ctx:
            validate_event_datetime_order(
                start_date=date(2026, 6, 15),
                start_time=None,
                end_date=date(2026, 6, 10),
                end_time=None,
            )
        self.assertIn("end_date", ctx.exception.detail)

    def test_rejects_end_time_before_start_time_on_same_day(self):
        with self.assertRaises(ValidationError) as ctx:
            validate_event_datetime_order(
                start_date=date(2026, 6, 15),
                start_time=time(18, 0),
                end_date=date(2026, 6, 15),
                end_time=time(10, 0),
            )
        self.assertIn("end_time", ctx.exception.detail)

    def test_allows_valid_range(self):
        validate_event_datetime_order(
            start_date=date(2026, 6, 10),
            start_time=time(9, 0),
            end_date=date(2026, 6, 15),
            end_time=time(17, 0),
        )

    def test_skips_when_either_date_missing(self):
        validate_event_datetime_order(
            start_date=date(2026, 6, 15),
            start_time=None,
            end_date=None,
            end_time=None,
        )


class EventSerializerDateValidationTests(TestCase):
    def test_serializer_rejects_invalid_dates_on_create(self):
        ser = EventSerializer(
            data={
                "name": "Bad dates",
                "start_date": "2026-06-15",
                "end_date": "2026-06-10",
                "organizer": ["owner@test.com"],
            }
        )
        self.assertFalse(ser.is_valid())
        self.assertIn("end_date", ser.errors)

    def test_serializer_rejects_invalid_dates_on_partial_update(self):
        user = User.objects.create_user(email="evt@test.com", password="x")
        workspace = Workspace.objects.create(name="WS")
        event = Event.objects.create(
            workspace=workspace,
            name="Existing",
            owner=user,
            start_date=date(2026, 6, 1),
            end_date=date(2026, 6, 5),
        )
        ser = EventSerializer(
            instance=event,
            data={"end_date": "2026-05-31"},
            partial=True,
        )
        self.assertFalse(ser.is_valid())
        self.assertIn("end_date", ser.errors)


class EventCreateApiDateValidationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="event-create@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Event WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/events/"

    def test_create_rejects_start_date_after_end_date(self):
        resp = self.client.post(
            self.url,
            {
                "name": "Invalid event",
                "start_date": "2026-06-15",
                "end_date": "2026-06-10",
                "organizer": [self.user.email],
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("end_date", resp.data)

    def test_create_accepts_valid_dates(self):
        resp = self.client.post(
            self.url,
            {
                "name": "Valid event",
                "start_date": "2026-06-10",
                "end_date": "2026-06-15",
                "organizer": [self.user.email],
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
