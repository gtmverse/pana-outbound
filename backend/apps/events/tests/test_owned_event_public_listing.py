"""Tests for owned-event public listing workflow."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.events.models import Event
from apps.events.services.owned_event_public_listing import (
    apply_public_listing_for_owned_event,
    is_public_listing_active,
    on_directory_entry_status_changed,
)
from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class OwnedEventPublicListingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="owned-public@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Owned Public WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )

    def _owned_event(self, **kwargs):
        return Event.objects.create(
            workspace=self.workspace,
            name=kwargs.pop("name", "Owned Summit"),
            owner=self.user,
            start_date="2026-09-01",
            end_date="2026-09-02",
            city="San Francisco",
            custom_fields_data={"event_participation": "owned"},
            **kwargs,
        )

    def test_private_owned_event_is_not_publicly_listable(self):
        event = self._owned_event()
        self.assertFalse(is_public_listing_active(event))

    def test_owned_event_share_landing_public_when_enabled(self):
        from apps.events.api.serializers import _event_landing_is_public

        event = self._owned_event()
        event.landing_page = {"enabled": True}
        event.landing_document = {
            "sections": [{"type": "hero", "props": {"headline": "Hi"}}],
        }
        event.save(update_fields=["landing_page", "landing_document", "updated_at"])
        self.assertTrue(_event_landing_is_public(event))

    @patch(
        "apps.events.services.owned_event_public_listing.notify_platform_admins_for_review"
    )
    def test_toggle_public_creates_draft_directory_entry(self, _notify):
        event = self._owned_event()
        apply_public_listing_for_owned_event(
            event,
            is_public_listing=True,
            actor=self.user,
        )
        event.refresh_from_db()
        self.assertEqual(event.public_listing_status, "pending_review")
        self.assertIsNotNone(event.directory_entry_id)
        entry = event.directory_entry
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)
        self.assertEqual(entry.payload.get("source_event_id"), str(event.id))
        self.assertEqual(entry.payload.get("source"), "owned_event")

    def test_toggle_private_archives_directory_entry(self):
        event = self._owned_event()
        apply_public_listing_for_owned_event(
            event,
            is_public_listing=True,
            actor=self.user,
        )
        entry_id = event.directory_entry_id
        apply_public_listing_for_owned_event(
            event,
            is_public_listing=False,
            actor=self.user,
            previous_status="pending_review",
        )
        event.refresh_from_db()
        self.assertEqual(event.public_listing_status, "private")
        entry = EventDirectoryEntry.objects.get(id=entry_id)
        self.assertEqual(entry.status, EventDirectoryStatus.ARCHIVED)

    def test_directory_publish_marks_event_public(self):
        event = self._owned_event(public_listing_status="pending_review")
        entry = EventDirectoryEntry.objects.create(
            slug="owned-summit",
            name=event.name,
            status=EventDirectoryStatus.DRAFT,
            payload={
                "source": "owned_event",
                "source_event_id": str(event.id),
                "source_workspace_id": str(self.workspace.id),
            },
        )
        event.directory_entry = entry
        event.save(update_fields=["directory_entry", "updated_at"])

        entry.status = EventDirectoryStatus.PUBLISHED
        entry.save(update_fields=["status", "updated_at"])
        on_directory_entry_status_changed(
            entry,
            previous_status=EventDirectoryStatus.DRAFT,
            reviewer=self.user,
        )

        event.refresh_from_db()
        self.assertEqual(event.public_listing_status, "public")
        self.assertTrue(is_public_listing_active(event))

    @override_settings(PLATFORM_ADMIN_EMAILS="admin@example.com")
    @patch("apps.events.services.owned_event_public_listing.send_mail")
    def test_notify_platform_admins_on_first_public_request(self, send_mail):
        from apps.events.services.owned_event_public_listing import (
            notify_platform_admins_for_review,
        )

        event = self._owned_event()
        notify_platform_admins_for_review(event, actor=self.user)
        send_mail.assert_called_once()
        self.assertIn("admin@example.com", send_mail.call_args.kwargs["recipient_list"])
