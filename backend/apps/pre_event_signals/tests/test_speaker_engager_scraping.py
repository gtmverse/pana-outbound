"""Tests for speaker post engager scraping."""

from datetime import date
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal
from apps.pre_event_signals.services.speaker_engager import (
    filter_relevant_posts,
    run_speaker_post_engager_scrape,
)
from apps.pre_event_signals.tasks import scrape_speaker_post_engagers
from apps.workspaces.models import Workspace

User = get_user_model()


class SpeakerEngagerScrapingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="speaker-engager@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Engager WS")
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date=date(2026, 6, 1),
            end_date=date(2026, 6, 2),
        )
        self.config = PreEventSignalConfig.objects.create(
            event=self.event,
            workspace=self.workspace,
            is_active=True,
            hashtags=["SaaSConnect2026"],
            speaker_handles=[
                {"platform": "linkedin", "handle": "https://www.linkedin.com/in/speaker1"},
            ],
        )

    @patch(
        "apps.pre_event_signals.services.speaker_engager.scrape_linkedin_post_engagers"
    )
    @patch(
        "apps.pre_event_signals.services.speaker_engager.scrape_linkedin_profile_posts"
    )
    def test_speaker_post_scraped_as_signal(self, mock_posts, mock_engagers):
        mock_posts.return_value = [
            {
                "publicIdentifier": "speaker1",
                "fullName": "Speaker One",
                "profileUrl": "https://www.linkedin.com/in/speaker1",
                "text": "Excited for #SaaSConnect2026",
                "postUrl": "https://www.linkedin.com/posts/speaker1-activity-1",
                "likesCount": 5,
                "postedAt": "2026-05-01T12:00:00Z",
            }
        ]
        mock_engagers.return_value = []

        stats = run_speaker_post_engager_scrape(self.config)

        self.assertEqual(stats["speaker_posts"], 1)
        self.assertTrue(
            SocialSignal.objects.filter(
                event=self.event,
                signal_type=SocialSignal.SignalType.SPEAKER_POST,
            ).exists()
        )
        mock_engagers.assert_not_called()

    @patch(
        "apps.pre_event_signals.services.speaker_engager.scrape_linkedin_post_engagers"
    )
    @patch(
        "apps.pre_event_signals.services.speaker_engager.scrape_linkedin_profile_posts"
    )
    def test_engagers_below_threshold_not_scraped(self, mock_posts, mock_engagers):
        mock_posts.return_value = [
            {
                "publicIdentifier": "speaker1",
                "fullName": "Speaker One",
                "profileUrl": "https://www.linkedin.com/in/speaker1",
                "text": "Hello world",
                "postUrl": "https://www.linkedin.com/posts/speaker1-activity-low",
                "likesCount": 10,
                "postedAt": "2026-05-01T12:00:00Z",
            }
        ]

        run_speaker_post_engager_scrape(self.config)

        mock_engagers.assert_not_called()

    @patch(
        "apps.pre_event_signals.services.speaker_engager.process_linkedin_post_engagers"
    )
    @patch(
        "apps.pre_event_signals.services.speaker_engager.scrape_linkedin_profile_posts"
    )
    def test_engagers_above_threshold_scraped(self, mock_posts, mock_process):
        mock_posts.return_value = [
            {
                "publicIdentifier": "speaker1",
                "fullName": "Speaker One",
                "profileUrl": "https://www.linkedin.com/in/speaker1",
                "text": "Big announcement",
                "postUrl": "https://www.linkedin.com/posts/speaker1-activity-high",
                "likesCount": 25,
                "postedAt": "2026-05-01T12:00:00Z",
            }
        ]
        mock_process.return_value = (3, None)

        stats = run_speaker_post_engager_scrape(self.config)

        self.assertEqual(stats["speaker_engagers"], 3)
        mock_process.assert_called_once()
        _, kwargs = mock_process.call_args
        self.assertTrue(kwargs.get("speaker_context"))

    @patch(
        "apps.pre_event_signals.services.speaker_engager.process_linkedin_post_engagers"
    )
    @patch(
        "apps.pre_event_signals.services.speaker_engager.scrape_linkedin_profile_posts"
    )
    def test_engager_scrape_rate_limit(self, mock_posts, mock_process):
        self.config.max_engager_scrapes_per_run = 1
        self.config.save(update_fields=["max_engager_scrapes_per_run"])
        mock_posts.return_value = [
            {
                "publicIdentifier": "speaker1",
                "postUrl": "https://www.linkedin.com/posts/speaker1-a",
                "likesCount": 30,
                "postedAt": "2026-05-01T12:00:00Z",
            },
            {
                "publicIdentifier": "speaker1",
                "postUrl": "https://www.linkedin.com/posts/speaker1-b",
                "likesCount": 40,
                "postedAt": "2026-05-02T12:00:00Z",
            },
        ]
        mock_process.return_value = (1, None)

        stats = run_speaker_post_engager_scrape(self.config)

        self.assertEqual(mock_process.call_count, 1)
        self.assertEqual(stats["engager_scrapes_run"], 1)
        self.assertEqual(stats["engager_scrapes_skipped"], 1)

    def test_irrelevant_posts_filtered(self):
        posts = [
            {
                "text": "Unrelated update",
                "postedAt": "2024-01-01T12:00:00Z",
            },
            {
                "text": "See you at #SaaSConnect2026",
                "postedAt": "2024-01-01T12:00:00Z",
            },
        ]
        relevant = filter_relevant_posts(posts, self.config.hashtags, self.event)
        self.assertEqual(len(relevant), 1)
        self.assertIn("SaaSConnect2026", relevant[0]["text"])

    @patch(
        "apps.pre_event_signals.services.speaker_engager.process_linkedin_post_engagers"
    )
    @patch(
        "apps.pre_event_signals.services.speaker_engager.scrape_linkedin_profile_posts"
    )
    def test_duplicate_engager_deduped_per_post(self, mock_posts, mock_process):
        mock_posts.return_value = [
            {
                "publicIdentifier": "speaker1",
                "postUrl": "https://www.linkedin.com/posts/speaker1-post-a",
                "likesCount": 30,
                "postedAt": "2026-05-01T12:00:00Z",
            },
            {
                "publicIdentifier": "speaker1",
                "postUrl": "https://www.linkedin.com/posts/speaker1-post-b",
                "likesCount": 30,
                "postedAt": "2026-05-02T12:00:00Z",
            },
        ]

        def _create_engager(post_url, event, workspace, **kwargs):
            from apps.pre_event_signals.services.signal_processor import process_raw_signal

            process_raw_signal(
                {
                    "publicIdentifier": "engager1",
                    "fullName": "Engager One",
                    "profileUrl": "https://www.linkedin.com/in/engager1",
                    "_source_post_url": post_url,
                },
                event,
                workspace,
                "speaker_engagement",
                "linkedin",
            )
            return 1, None

        mock_process.side_effect = _create_engager

        run_speaker_post_engager_scrape(self.config)

        self.assertEqual(
            SocialSignal.objects.filter(
                event=self.event,
                signal_type=SocialSignal.SignalType.SPEAKER_ENGAGEMENT,
                social_handle="engager1",
            ).count(),
            2,
        )

    @patch("apps.pre_event_signals.tasks.run_speaker_post_engager_scrape")
    def test_celery_task_delegates_to_service(self, mock_run):
        mock_run.return_value = {"speaker_posts": 1, "speaker_engagers": 2}
        result = scrape_speaker_post_engagers(str(self.config.id))
        self.assertEqual(result["speaker_posts"], 1)
        mock_run.assert_called_once()
