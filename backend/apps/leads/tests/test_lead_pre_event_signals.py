"""API tests for lead pre-event signal context."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal
from apps.pre_event_signals.services.signal_conversion import convert_signal_to_lead
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadPreEventSignalsApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="lead-signals@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Lead Signals WS")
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
            end_date="2026-06-02",
        )
        PreEventSignalConfig.objects.create(
            event=self.event,
            workspace=self.workspace,
        )
        self.signal = SocialSignal.objects.create(
            event=self.event,
            workspace=self.workspace,
            platform=SocialSignal.Platform.LINKEDIN,
            signal_type=SocialSignal.SignalType.HASHTAG_POST,
            social_handle="janesmith",
            social_name="Jane Smith",
            social_profile_url="https://www.linkedin.com/in/janesmith",
            social_headline="VP Sales @ Acme",
            post_url="https://www.linkedin.com/posts/janesmith-activity-123",
            post_content="Full post body about HR technology trends.",
            signal_date="2026-05-15T12:00:00Z",
            signal_score=72,
            review_status=SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW,
            enrichment_data={"status": "completed", "email": "jane@acme.com"},
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch("apps.pre_event_signals.tasks.enrich_signal_lead")
    def test_lead_pre_event_signals_endpoint_returns_linked_signal(self, mock_enrich):
        lead = convert_signal_to_lead(
            self.signal,
            self.workspace,
            self.event,
            self.user,
            trigger_enrichment=False,
        )

        response = self.client.get(
            f"/api/v1/{self.workspace.id}/leads/{lead.id}/pre-event-signals/",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        item = response.data["results"][0]
        self.assertEqual(item["signal_id"], str(self.signal.id))
        self.assertEqual(item["post_content"], self.signal.post_content)
        self.assertEqual(item["signal_score"], 72)
        self.assertEqual(item["source"], "signal")

    @patch("apps.pre_event_signals.tasks.enrich_signal_lead")
    def test_lead_pre_event_signals_accepts_lead_slug(self, mock_enrich):
        lead = convert_signal_to_lead(
            self.signal,
            self.workspace,
            self.event,
            self.user,
            trigger_enrichment=False,
        )
        lead.slug = "L44Z9XAL"
        lead.save(update_fields=["slug"])

        response = self.client.get(
            f"/api/v1/{self.workspace.id}/leads/{lead.slug}/pre-event-signals/",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)

    def test_lead_pre_event_signals_falls_back_to_snapshot(self):
        lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            first_name="Legacy",
            last_name="Lead",
            source="pre_event_signal",
            captured_by=self.user,
            raw_payload={
                "pre_event_signal_id": str(self.signal.id),
                "pre_event_context": {
                    "signal_id": str(self.signal.id),
                    "platform": "linkedin",
                    "signal_type": "hashtag_post",
                    "post_content": "Stored snapshot content",
                    "signal_score": 55,
                },
            },
        )

        response = self.client.get(
            f"/api/v1/{self.workspace.id}/leads/{lead.id}/pre-event-signals/",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(
            response.data["results"][0]["post_content"],
            "Stored snapshot content",
        )
        self.assertEqual(response.data["results"][0]["source"], "snapshot")
