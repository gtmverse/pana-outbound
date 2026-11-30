"""Tests for promoting AI DiscoveredEvent → draft EventDirectoryEntry."""

from datetime import date
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
from apps.events.services.discovered_to_directory import (
    find_directory_entry_for_discovered,
    map_discovered_to_directory_fields,
    submit_discovered_to_directory,
)
from apps.events.services.discovery_verify import find_directory_by_url, normalize_event_url
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.workspaces.models import Workspace

User = get_user_model()


@override_settings(DISCOVERY_PAGE_CORROBORATE=False, DISCOVERY_REQUIRE_SOURCE_URL=False)
class DiscoveredToDirectoryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="curator@example.com",
            password="pass12345",
        )
        self.workspace = Workspace.objects.create(name="Curation WS")
        self.row = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=DiscoveredEvent.make_dedupe_key(
                self.workspace.id, "SaaStr AI Annual 2027", date(2027, 5, 11)
            ),
            event_name="SaaStr AI Annual 2027",
            start_date=date(2027, 5, 11),
            end_date=date(2027, 5, 12),
            city="San Mateo",
            country="USA",
            region="north_america",
            category="SaaS / Software",
            event_type="conference",
            icp_fit_score=87,
            status=DiscoveredEventStatus.SUGGESTED,
            payload={
                "event_name": "SaaStr AI Annual 2027",
                "event_url": "https://www.saastrannual.com/",
                "registration_url": "https://www.saastrannual.com/buy-tickets",
                "icp_fit_reason": "High density of SaaS founders",
                "validation": {"status": "verified"},
                "venue": {"city": "San Mateo", "country": "USA"},
            },
            fetched_at=timezone.now(),
        )

    def test_map_sets_core_fields(self):
        fields = map_discovered_to_directory_fields(self.row)
        self.assertEqual(fields["name"], "SaaStr AI Annual 2027")
        self.assertEqual(fields["event_url"], "https://www.saastrannual.com/")
        self.assertEqual(
            fields["ticket_url"], "https://www.saastrannual.com/buy-tickets"
        )
        self.assertIn("San Mateo", fields["location"])
        self.assertEqual(fields["industry"], "SaaS / Software")
        self.assertEqual(fields["payload"]["source"], "discovered_event")
        self.assertTrue(fields["source_item_id"].startswith("discovered:"))

    def test_submit_creates_draft(self):
        entry, created = submit_discovered_to_directory(self.row, actor=self.user)
        self.assertTrue(created)
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)
        self.assertEqual(entry.name, "SaaStr AI Annual 2027")
        self.row.refresh_from_db()
        self.assertEqual(
            self.row.payload["directory_submission"]["entry_id"], str(entry.id)
        )
        self.assertEqual(find_directory_entry_for_discovered(self.row).id, entry.id)

    def test_submit_idempotent_updates_draft(self):
        entry1, created1 = submit_discovered_to_directory(self.row, actor=self.user)
        self.assertTrue(created1)
        self.row.event_name = "SaaStr AI Annual 2027 Updated"
        self.row.save(update_fields=["event_name", "updated_at"])
        entry2, created2 = submit_discovered_to_directory(self.row, actor=self.user)
        self.assertFalse(created2)
        self.assertEqual(entry1.id, entry2.id)
        entry2.refresh_from_db()
        self.assertEqual(entry2.name, "SaaStr AI Annual 2027 Updated")
        self.assertEqual(entry2.status, EventDirectoryStatus.DRAFT)
        self.assertEqual(EventDirectoryEntry.objects.count(), 1)

    def test_submit_does_not_unpublish_live_entry(self):
        entry, _ = submit_discovered_to_directory(self.row, actor=self.user)
        entry.status = EventDirectoryStatus.PUBLISHED
        entry.save(update_fields=["status", "updated_at"])
        entry2, created = submit_discovered_to_directory(self.row, actor=self.user)
        self.assertFalse(created)
        self.assertEqual(entry2.id, entry.id)
        entry2.refresh_from_db()
        self.assertEqual(entry2.status, EventDirectoryStatus.PUBLISHED)

    def _unleash_discovered(self):
        return DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=DiscoveredEvent.make_dedupe_key(
                self.workspace.id, "UNLEASH 2026 Paris", date(2026, 10, 20)
            ),
            event_name="UNLEASH 2026 Paris",
            start_date=date(2026, 10, 20),
            end_date=date(2026, 10, 22),
            city="Paris",
            country="France",
            category="HR",
            status=DiscoveredEventStatus.SUGGESTED,
            payload={
                "event_name": "UNLEASH 2026 Paris",
                "event_url": "https://unleash.com/world",
            },
            fetched_at=timezone.now(),
        )

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_submit_links_same_url_instead_of_creating_a_draft(self, _embed):
        listed = EventDirectoryEntry.objects.create(
            slug=f"unleash-world-{uuid4().hex[:8]}",
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://www.unleash.com/world/?utm=directory",
            start_date=date(2026, 10, 20),
            end_date=date(2026, 10, 22),
        )
        row = self._unleash_discovered()
        entry, created = submit_discovered_to_directory(row, actor=self.user, auto=True)
        self.assertFalse(created)
        self.assertEqual(entry.id, listed.id)
        self.assertEqual(EventDirectoryEntry.objects.count(), 1)
        row.refresh_from_db()
        self.assertEqual(row.payload["directory_submission"]["entry_id"], str(listed.id))

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_submit_links_a_pending_entry_with_the_same_url(self, _embed):
        listed = EventDirectoryEntry.objects.create(
            slug=f"unleash-pending-{uuid4().hex[:8]}",
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.AI_DISCOVERY,
            event_url="https://UNLEASH.com/world/",
            start_date=date(2026, 10, 20),
        )
        row = self._unleash_discovered()
        entry, created = submit_discovered_to_directory(row, actor=self.user, auto=True)
        self.assertFalse(created)
        self.assertEqual(entry.id, listed.id)
        self.assertEqual(EventDirectoryEntry.objects.count(), 1)

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_rejected_url_match_still_creates_a_draft(self, _embed):
        EventDirectoryEntry.objects.create(
            slug=f"unleash-rejected-{uuid4().hex[:8]}",
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.REJECTED,
            event_url="https://www.unleash.com/world",
            start_date=date(2026, 10, 20),
        )
        row = self._unleash_discovered()
        entry, created = submit_discovered_to_directory(row, actor=self.user, auto=True)
        self.assertTrue(created)
        self.assertNotEqual(entry.name, "UNLEASH World 2026")
        self.assertEqual(entry.name, "UNLEASH 2026 Paris")
        self.assertEqual(EventDirectoryEntry.objects.count(), 2)

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_different_year_same_url_creates_a_new_draft(self, _embed):
        EventDirectoryEntry.objects.create(
            slug=f"unleash-2026-{uuid4().hex[:8]}",
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://www.unleash.com/world/",
            start_date=date(2026, 10, 20),
            end_date=date(2026, 10, 22),
        )
        row = self._unleash_discovered()
        row.event_name = "UNLEASH 2027"
        row.start_date = date(2027, 10, 20)
        row.end_date = date(2027, 10, 22)
        row.save()
        entry, created = submit_discovered_to_directory(row, actor=self.user, auto=True)
        self.assertTrue(created)
        self.assertEqual(entry.name, "UNLEASH 2027")
        self.assertEqual(EventDirectoryEntry.objects.count(), 2)

    @patch("django.utils.timezone.localdate", return_value=date(2026, 10, 2))
    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_past_listing_does_not_absorb_the_next_edition(self, _embed, _today):
        EventDirectoryEntry.objects.create(
            slug=f"kjif-2026-{uuid4().hex[:8]}",
            name="Kerala Jewellery International Fair (KJIF) 2026",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://kjif.in/",
            start_date=date(2026, 7, 1),
            end_date=date(2026, 7, 4),
        )
        row = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=f"kjif-{uuid4().hex[:8]}",
            event_name="Kerala Jewellery International Fair 2027",
            start_date=date(2027, 7, 1),
            end_date=date(2027, 7, 4),
            city="Kochi",
            country="India",
            category="Jewellery",
            status=DiscoveredEventStatus.SUGGESTED,
            payload={
                "event_name": "Kerala Jewellery International Fair 2027",
                "event_url": "https://www.kjif.in/",
            },
            fetched_at=timezone.now(),
        )
        entry, created = submit_discovered_to_directory(row, actor=self.user, auto=True)
        self.assertTrue(created)
        self.assertEqual(entry.name, "Kerala Jewellery International Fair 2027")
        self.assertIn("duplicate_warning", entry.payload)
        self.assertEqual(EventDirectoryEntry.objects.count(), 2)

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_different_paths_are_not_the_same_event(self, _embed):
        listed = EventDirectoryEntry.objects.create(
            slug=f"ex-2026-{uuid4().hex[:8]}",
            name="Example 2026",
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://ex.com/2026",
            start_date=date(2026, 5, 1),
        )
        self.assertIsNone(
            find_directory_by_url("https://ex.com/2027", start=date(2027, 5, 1))
        )
        self.assertNotEqual(listed.event_url, "https://ex.com/2027")

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_external_agent_draft_is_not_linked(self, _embed):
        EventDirectoryEntry.objects.create(
            slug=f"agent-private-{uuid4().hex[:8]}",
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.DRAFT,
            review_status=DirectoryReviewStatus.PENDING,
            source=DirectoryEntrySource.EXTERNAL_AGENT,
            event_url="https://unleash.com/world",
            start_date=date(2026, 10, 20),
        )
        row = self._unleash_discovered()
        entry, created = submit_discovered_to_directory(row, actor=self.user, auto=True)
        self.assertTrue(created)
        self.assertEqual(entry.source, DirectoryEntrySource.AI_DISCOVERY)
        self.assertEqual(EventDirectoryEntry.objects.count(), 2)

    @patch("apps.platform.services.directory_search.refresh_search_vectors", return_value=None)
    def test_archived_entry_is_not_linked(self, _embed):
        EventDirectoryEntry.objects.create(
            slug=f"unleash-archived-{uuid4().hex[:8]}",
            name="UNLEASH World 2026",
            status=EventDirectoryStatus.ARCHIVED,
            review_status=DirectoryReviewStatus.APPROVED,
            event_url="https://www.unleash.com/world",
            start_date=date(2026, 10, 20),
        )
        row = self._unleash_discovered()
        entry, created = submit_discovered_to_directory(row, actor=self.user, auto=True)
        self.assertTrue(created)
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)
        self.assertEqual(EventDirectoryEntry.objects.count(), 2)

    def test_placeholder_urls_do_not_normalise(self):
        self.assertEqual(normalize_event_url("N/A"), "")
        self.assertEqual(normalize_event_url("none"), "")
        self.assertEqual(normalize_event_url("mailto:a@b.com"), "")
        self.assertEqual(
            normalize_event_url("https://unleash.com:8443/world"),
            "unleash.com/world",
        )

    def test_dismissed_cannot_submit(self):
        self.row.status = DiscoveredEventStatus.DISMISSED
        self.row.save(update_fields=["status", "updated_at"])
        with self.assertRaises(ValueError):
            submit_discovered_to_directory(self.row, actor=self.user)


@override_settings(
    DISCOVERY_PAGE_CORROBORATE=False,
    DISCOVERY_REQUIRE_SOURCE_URL=False,
    DISCOVERY_AUTO_SUBMIT_DIRECTORY=True,
    DISCOVERY_DIRECTORY_NOTIFY=True,
)
class DiscoveredAutoSubmitNotifyTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="curator2@example.com",
            password="pass12345",
        )
        self.workspace = Workspace.objects.create(name="Auto Curation WS")
        self.row = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=DiscoveredEvent.make_dedupe_key(
                self.workspace.id, "GitHub Universe 2026", date(2026, 10, 28)
            ),
            event_name="GitHub Universe 2026",
            start_date=date(2026, 10, 28),
            city="San Francisco",
            country="USA",
            category="SaaS / Software",
            status=DiscoveredEventStatus.SUGGESTED,
            payload={
                "event_name": "GitHub Universe 2026",
                "event_url": "https://githubuniverse.com/",
                "validation": {"status": "needs_review"},
            },
            fetched_at=timezone.now(),
        )

    @patch(
        "apps.events.services.discovered_to_directory.notify_platform_admins_of_ai_directory_drafts"
    )
    def test_auto_submit_matched_creates_and_notifies(self, mock_notify):
        from apps.events.services.discovered_to_directory import (
            auto_submit_matched_to_directory,
        )

        result = auto_submit_matched_to_directory(
            self.workspace.id,
            [str(self.row.id)],
            prompt="ai events in america",
            actor=self.user,
        )
        self.assertEqual(result["stats"]["created"], 1)
        mock_notify.assert_called_once()
        kwargs = mock_notify.call_args.kwargs
        self.assertEqual(len(kwargs["created_entries"]), 1)
        self.assertEqual(kwargs["prompt"], "ai events in america")
        entry = EventDirectoryEntry.objects.get()
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)

    @patch("django.core.mail.send_mail")
    def test_notify_sends_digest_email(self, send_mail):
        from apps.events.services.discovered_to_directory import (
            notify_platform_admins_of_ai_directory_drafts,
            submit_discovered_to_directory,
        )

        entry, _ = submit_discovered_to_directory(self.row, actor=self.user, auto=True)
        with patch(
            "apps.events.services.discovered_to_directory._platform_admin_emails",
            return_value=["onboarding@example.com"],
        ):
            notify_platform_admins_of_ai_directory_drafts(
                workspace=self.workspace,
                created_entries=[entry],
                prompt="saas events",
                actor=self.user,
            )
        send_mail.assert_called_once()
        args, kwargs = send_mail.call_args
        self.assertIn("Unpublished", kwargs.get("subject") or args[0])
        self.assertEqual(kwargs.get("recipient_list") or args[3], ["onboarding@example.com"])

    @override_settings(DISCOVERY_AUTO_SUBMIT_DIRECTORY=False)
    def test_auto_submit_can_be_disabled(self):
        from apps.events.services.discovered_to_directory import (
            auto_submit_matched_to_directory,
        )

        result = auto_submit_matched_to_directory(
            self.workspace.id, [str(self.row.id)]
        )
        self.assertTrue(result.get("disabled"))
        self.assertEqual(EventDirectoryEntry.objects.count(), 0)
