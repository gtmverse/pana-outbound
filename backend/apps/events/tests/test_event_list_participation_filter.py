"""Filter events list by owned vs sponsored participation."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventListParticipationFilterTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="participation-filter@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(
            name="Participation Filter WS",
            owner=self.user,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/events/"

        self.owned = Event.objects.create(
            workspace=self.workspace,
            name="Owned Summit",
            owner=self.user,
            start_date="2026-09-01",
            end_date="2026-09-02",
            custom_fields_data={"event_participation": "owned"},
        )
        self.sponsored = Event.objects.create(
            workspace=self.workspace,
            name="Sponsored Expo",
            owner=self.user,
            start_date="2026-10-01",
            end_date="2026-10-02",
            custom_fields_data={"event_participation": "sponsored"},
        )
        self.legacy = Event.objects.create(
            workspace=self.workspace,
            name="Legacy Event",
            owner=self.user,
            start_date="2026-11-01",
            end_date="2026-11-02",
            custom_fields_data={},
        )

    def _ids(self, response):
        payload = response.data
        results = payload.get("results", payload) if isinstance(payload, dict) else payload
        return {str(item["id"]) for item in results}

    def test_filter_owned(self):
        response = self.client.get(self.url, {"participation": "owned", "segment": "all"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = self._ids(response)
        self.assertEqual(ids, {str(self.owned.id)})

    def test_filter_sponsored_includes_legacy(self):
        response = self.client.get(
            self.url, {"participation": "sponsored", "segment": "all"}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = self._ids(response)
        self.assertEqual(ids, {str(self.sponsored.id), str(self.legacy.id)})

    def test_no_participation_filter_returns_all(self):
        response = self.client.get(self.url, {"segment": "all"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = self._ids(response)
        self.assertEqual(
            ids,
            {str(self.owned.id), str(self.sponsored.id), str(self.legacy.id)},
        )
