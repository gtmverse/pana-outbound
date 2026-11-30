"""Tests for author-grouped signal processing."""

from datetime import date
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.events.models import Event
from apps.pre_event_signals.models import SocialSignal
from apps.pre_event_signals.services.signal_processor import process_raw_signal
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class ProcessRawSignalGroupingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="group-signal@test.com",
            email="group-signal@test.com",
            password="test",
        )
        self.workspace = Workspace.objects.create(name="Group WS", slug="group-ws")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="SaaStr Annual",
            start_date=date(2026, 5, 15),
        )

    def test_same_author_multiple_posts_merge_into_one_row(self):
        raw_a = {
            "handle": "janesmith",
            "fullName": "Jane Smith",
            "profileUrl": "https://www.linkedin.com/in/janesmith",
            "postUrl": "https://www.linkedin.com/posts/janesmith-a",
            "text": "See you at #SaaStr!",
            "postedAt": "2026-04-01T12:00:00Z",
            "likesCount": 10,
        }
        raw_b = {
            "handle": "janesmith",
            "fullName": "Jane Smith",
            "profileUrl": "https://www.linkedin.com/in/janesmith",
            "postUrl": "https://www.linkedin.com/posts/janesmith-b",
            "text": "Speaking at the main stage!",
            "postedAt": "2026-04-10T12:00:00Z",
            "likesCount": 25,
        }

        first = process_raw_signal(
            raw_a, self.event, self.workspace, "hashtag_post", "linkedin"
        )
        second = process_raw_signal(
            raw_b, self.event, self.workspace, "hashtag_post", "linkedin"
        )

        self.assertEqual(first.id, second.id)
        self.assertEqual(
            SocialSignal.objects.filter(
                event=self.event, social_handle="janesmith"
            ).count(),
            1,
        )
        second.refresh_from_db()
        self.assertEqual(second.intelligence_data.get("post_count"), 2)
        self.assertIn("attending", second.intelligence_data.get("role_labels", []))
        self.assertIn("speaking", second.intelligence_data.get("role_labels", []))

    def test_company_author_kind_set(self):
        raw = {
            "handle": "acme-corp",
            "fullName": "Acme Corp",
            "profileUrl": "https://www.linkedin.com/company/acme-corp",
            "postUrl": "https://www.linkedin.com/posts/acme-corp-1",
            "text": "Visit our booth at the show!",
            "postedAt": "2026-04-01T12:00:00Z",
            "likesCount": 5,
        }
        signal = process_raw_signal(
            raw, self.event, self.workspace, "hashtag_post", "linkedin"
        )
        self.assertEqual(signal.author_kind, SocialSignal.AuthorKind.COMPANY)
        self.assertIn("booth", signal.intelligence_data.get("role_labels", []))

    @patch("apps.pre_event_signals.services.signal_conversion.enrich_signal_lead")
    def test_company_cannot_convert_to_lead(self, _mock_enrich):
        from apps.pre_event_signals.services.signal_conversion import convert_signal_to_lead

        signal = SocialSignal.objects.create(
            event=self.event,
            workspace=self.workspace,
            platform="linkedin",
            signal_type="hashtag_post",
            author_kind=SocialSignal.AuthorKind.COMPANY,
            social_handle="acme-corp",
            social_name="Acme Corp",
            social_profile_url="https://www.linkedin.com/company/acme-corp",
            signal_date=timezone.now(),
            review_status=SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW,
            enrichment_data={"status": "completed", "enrichment_kind": "company"},
        )
        with self.assertRaises(ValueError):
            convert_signal_to_lead(
                signal,
                self.workspace,
                self.event,
                self.user,
                trigger_enrichment=False,
            )
