"""Tests for lead notes sentiment scoring."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_scoring import ScoringContext, compute_ai_lead_score
from apps.leads.services.notes_sentiment import (
    keyword_notes_sentiment_score,
    resolve_notes_sentiment_for_lead,
    score_notes_sentiment,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class NotesSentimentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="notes-sentiment@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Notes Sentiment WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
        )
        self.person = Person.objects.create(
            primary_email="notes@acme.com",
            full_name="Jane Doe",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            first_name="Jane",
            last_name="Doe",
            captured_by=self.user,
            notes="Very excited to see a demo next week.",
        )

    def test_keyword_positive(self):
        self.assertEqual(
            keyword_notes_sentiment_score("Keen and ready to move forward"),
            85,
        )

    def test_keyword_negative(self):
        self.assertEqual(
            keyword_notes_sentiment_score("Not interested, no budget this year"),
            20,
        )

    def test_keyword_neutral(self):
        self.assertEqual(keyword_notes_sentiment_score("Met at booth"), 50)

    @patch("common.openai_json.is_ai_available", return_value=False)
    def test_score_notes_sentiment_falls_back_without_ai(self, _mock_ai):
        score, source = score_notes_sentiment("Interested in pricing")
        self.assertEqual(source, "keyword")
        self.assertEqual(score, 85)

    @patch("common.openai_json.openai_json_chat")
    @patch("common.openai_json.is_ai_available", return_value=True)
    def test_score_notes_sentiment_uses_llm(self, _mock_available, mock_chat):
        mock_chat.return_value = {"score": 92}
        score, source = score_notes_sentiment("Strong buying signals")
        self.assertEqual(source, "llm")
        self.assertEqual(score, 92)

    def test_resolve_caches_on_lead_raw_payload(self):
        score1, source1, updated1 = resolve_notes_sentiment_for_lead(self.lead)
        self.assertTrue(updated1)
        self.assertIn("notes_sentiment", self.lead.raw_payload)

        score2, source2, updated2 = resolve_notes_sentiment_for_lead(self.lead)
        self.assertFalse(updated2)
        self.assertEqual(score1, score2)
        self.assertEqual(source2, source1)

    def test_ai_lead_score_uses_resolved_notes_sentiment(self):
        ctx = ScoringContext(
            notes=self.lead.notes,
            notes_sentiment_score=95,
            notes_sentiment_source="llm",
            event_interest_level="hot",
        )
        _, breakdown = compute_ai_lead_score(80, ctx)
        self.assertEqual(breakdown["notes_sentiment_raw"], 95)
        self.assertEqual(breakdown["notes_sentiment_source"], "llm")
