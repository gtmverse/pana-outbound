"""Tests for speaker handle auto-discovery."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.pre_event_signals.models import PreEventSignalConfig
from apps.pre_event_signals.services.speaker_discovery import (
    _build_speaker_page_candidates,
    _extract_speakers_from_html,
    discover_speakers_from_linkedin_event,
    discover_speakers_from_website,
    merge_speaker_handles,
)
from apps.pre_event_signals.tasks import discover_speakers_task
from apps.workspaces.models import Workspace

User = get_user_model()

SPEAKER_HTML = """
<html><body>
  <div class="speaker-card">
    <h3>Jane Smith</h3>
    <p class="speaker-title">VP Product</p>
    <p class="speaker-company">Acme Corp</p>
    <a href="https://www.linkedin.com/in/janesmith">LinkedIn</a>
  </div>
</body></html>
"""


class SpeakerDiscoveryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="speaker-discovery@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Discovery WS")
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            map_link="https://example.com/event",
        )
        self.config = PreEventSignalConfig.objects.create(
            event=self.event,
            workspace=self.workspace,
            linkedin_event_url="https://www.linkedin.com/events/123",
        )

    @patch("apps.pre_event_signals.services.speaker_discovery.scrape_linkedin_event_speakers")
    def test_discover_from_linkedin_event_url(self, mock_scrape):
        mock_scrape.return_value = [
            {
                "fullName": "Jane Smith",
                "profileUrl": "https://www.linkedin.com/in/janesmith",
                "headline": "VP Product @ Acme",
            }
        ]
        candidates = discover_speakers_from_linkedin_event(self.config.linkedin_event_url)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["name"], "Jane Smith")
        self.assertIn("linkedin.com/in/janesmith", candidates[0]["linkedin_url"])

    @patch("apps.pre_event_signals.services.speaker_discovery._fetch_first_speaker_page")
    def test_discover_from_website_speaker_page(self, mock_fetch):
        mock_fetch.return_value = SPEAKER_HTML
        candidates = discover_speakers_from_website("https://example.com/event", self.event.name)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["name"], "Jane Smith")
        self.assertEqual(candidates[0]["company"], "Acme Corp")

    def test_website_fallback_url_patterns(self):
        urls = _build_speaker_page_candidates("https://example.com/event")
        self.assertIn("https://example.com/event/speakers", urls)
        self.assertIn("https://example.com/event/agenda", urls)
        self.assertIn("https://example.com/event/schedule", urls)

    @patch("apps.pre_event_signals.services.speaker_discovery._extract_speakers_with_llm")
    @patch("apps.pre_event_signals.services.speaker_discovery.settings")
    def test_llm_fallback_only_when_structured_fails(self, mock_settings, mock_llm):
        mock_settings.OPENAI_API_KEY = "test-key"
        mock_llm.return_value = [{"name": "LLM Speaker", "title": "", "company": ""}]
        html = "<html><body><p>No speaker markup here</p></body></html>"
        speakers = _extract_speakers_from_html(html, self.event.name)
        mock_llm.assert_called_once()
        self.assertEqual(speakers[0]["name"], "LLM Speaker")

    def test_confirm_speakers_merges_into_config(self):
        self.config.speaker_handles = [
            {"platform": "linkedin", "handle": "https://www.linkedin.com/in/existing"},
        ]
        merged = merge_speaker_handles(
            self.config.speaker_handles,
            [
                {"platform": "linkedin", "handle": "https://www.linkedin.com/in/existing"},
                {"platform": "linkedin", "handle": "https://www.linkedin.com/in/newspeaker"},
            ],
        )
        self.assertEqual(len(merged), 2)

    @patch("apps.pre_event_signals.services.speaker_discovery.discover_speakers")
    def test_celery_task_stores_candidates(self, mock_discover):
        mock_discover.return_value = [
            {"name": "Jane Smith", "linkedin_url": "https://www.linkedin.com/in/jane"},
        ]
        result = discover_speakers_task(
            str(self.config.id),
            "linkedin_event",
            self.config.linkedin_event_url,
        )
        self.config.refresh_from_db()
        self.assertEqual(result["discovery_status"], "completed")
        self.assertEqual(len(self.config.raw_payload["speaker_candidates"]), 1)
