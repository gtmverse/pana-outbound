"""Bulk delete must not wipe the whole directory when scoped to one tab."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.platform.api.views import EventDirectoryBulkDeleteView
from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole


User = get_user_model()


class EventDirectoryBulkDeleteTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.user = User.objects.create_user(
            email="admin@example.com",
            password="pass",
        )
        PlatformAdmin.objects.create(
            user=self.user,
            role=PlatformAdminRole.ADMIN,
        )
        self.published = EventDirectoryEntry.objects.create(
            slug="pub-one",
            name="Published One",
            status=EventDirectoryStatus.PUBLISHED,
        )
        self.published_two = EventDirectoryEntry.objects.create(
            slug="pub-two",
            name="Published Two",
            status=EventDirectoryStatus.PUBLISHED,
        )
        self.draft = EventDirectoryEntry.objects.create(
            slug="draft-one",
            name="Draft One",
            status=EventDirectoryStatus.DRAFT,
        )

    def _post(self, data):
        request = self.factory.post(
            "/v1/platform/event-directory/bulk-delete/",
            data,
            format="json",
        )
        force_authenticate(request, user=self.user)
        return EventDirectoryBulkDeleteView.as_view()(request)

    def test_delete_all_without_status_rejects_legacy_confirm(self):
        response = self._post(
            {
                "delete_all": True,
                "hard": True,
                "confirm": "DELETE_ALL",
            }
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(EventDirectoryEntry.objects.count(), 3)

    def test_delete_all_published_keeps_drafts(self):
        response = self._post(
            {
                "delete_all": True,
                "hard": True,
                "status": "published",
                "confirm": "DELETE_ALL",
            }
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["deleted"], 2)
        self.assertEqual(EventDirectoryEntry.objects.count(), 1)
        self.assertTrue(
            EventDirectoryEntry.objects.filter(id=self.draft.id).exists()
        )

    def test_delete_all_unpublished_keeps_published(self):
        response = self._post(
            {
                "delete_all": True,
                "hard": True,
                "status": "unpublished",
                "confirm": "DELETE_ALL",
            }
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["deleted"], 1)
        self.assertEqual(EventDirectoryEntry.objects.count(), 2)
        self.assertTrue(
            EventDirectoryEntry.objects.filter(id=self.published.id).exists()
        )

    def test_delete_entire_directory_requires_strong_confirm(self):
        response = self._post(
            {
                "delete_all": True,
                "hard": True,
                "status": "all",
                "confirm": "DELETE_ENTIRE_DIRECTORY",
            }
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["deleted"], 3)
        self.assertEqual(EventDirectoryEntry.objects.count(), 0)

    def test_archive_selected_ids_only(self):
        response = self._post({"ids": [str(self.published.id)]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["archived"], 1)
        self.published.refresh_from_db()
        self.assertEqual(self.published.status, EventDirectoryStatus.ARCHIVED)
        self.published_two.refresh_from_db()
        self.assertEqual(
            self.published_two.status, EventDirectoryStatus.PUBLISHED
        )
        self.assertEqual(EventDirectoryEntry.objects.count(), 3)
