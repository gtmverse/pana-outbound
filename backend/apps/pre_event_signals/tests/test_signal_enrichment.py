"""Tests for pre-event signal Apollo enrichment."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal
from apps.pre_event_signals.services.signal_enrichment import enrich_signal
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

APOLLO_PERSON = {
    "email": "jane@acme.com",
    "phone_number": "+15551234567",
    "title": "VP Sales",
    "linkedin_url": "https://linkedin.com/in/janedoe",
    "organization": {
        "name": "Acme Inc",
        "website_url": "https://acme.com",
        "primary_domain": "acme.com",
        "industry": "Software",
        "estimated_num_employees": 250,
    },
}

APOLLO_ORG = {
    "name": "Acme Inc",
    "primary_domain": "acme.com",
    "industry": "Software",
    "estimated_num_employees": 250,
    "annual_revenue": 25_000_000,
    "latest_funding_stage": "Series B",
}


class SignalEnrichmentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="signal-enrich@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Enrich WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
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
            signal_date="2026-05-15T12:00:00Z",
            review_status=SocialSignal.ReviewStatus.PENDING,
        )

    @patch("apps.pre_event_signals.services.signal_enrichment.ApolloService.enrich_organization")
    @patch("apps.pre_event_signals.services.signal_enrichment.ApolloService.match_person_params")
    def test_enrich_signal_stores_firmographics(self, mock_match, mock_org):
        mock_match.return_value = (APOLLO_PERSON, 200)
        mock_org.return_value = (APOLLO_ORG, 200)

        result = enrich_signal(self.signal)
        self.signal.refresh_from_db()

        self.assertEqual(result["status"], "completed")
        self.assertEqual(self.signal.enrichment_data["employee_count"], 250)
        self.assertEqual(self.signal.enrichment_data["company_size"], "mid_market")
        self.assertEqual(self.signal.enrichment_data["annual_revenue"], "10m_50m")
        self.assertEqual(self.signal.enrichment_data["funding_stage"], "Series B")
        self.assertEqual(self.signal.enrichment_data["email"], "jane@acme.com")
        self.assertEqual(
            self.signal.review_status,
            SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW,
        )
        mock_match.assert_called_once_with(
            linkedin_url="https://www.linkedin.com/in/janesmith",
            first_name="Jane",
            last_name="Smith",
            organization_name="Acme",
            reveal_personal_emails=True,
        )
        mock_org.assert_called_once()

    @patch("apps.pre_event_signals.services.signal_enrichment.ApolloService.enrich_organization")
    @patch("apps.pre_event_signals.services.signal_enrichment.ApolloService.match_person_params")
    def test_enrich_signal_respects_email_reveal_off(self, mock_match, mock_org):
        mock_match.return_value = (APOLLO_PERSON, 200)
        mock_org.return_value = (APOLLO_ORG, 200)
        self.workspace.apollo_reveal_personal_emails = False
        self.workspace.save(update_fields=["apollo_reveal_personal_emails"])

        enrich_signal(self.signal)

        kwargs = mock_match.call_args.kwargs
        self.assertNotIn("reveal_personal_emails", kwargs)
        self.assertEqual(kwargs["linkedin_url"], "https://www.linkedin.com/in/janesmith")
        self.assertEqual(kwargs["organization_name"], "Acme")

    @patch("apps.pre_event_signals.services.signal_enrichment.ApolloService.enrich_organization")
    @patch("apps.pre_event_signals.services.signal_enrichment.ApolloService.match_person_params")
    def test_strips_linkedin_tracking_query_params(self, mock_match, mock_org):
        mock_match.return_value = (APOLLO_PERSON, 200)
        mock_org.return_value = (APOLLO_ORG, 200)
        self.signal.social_profile_url = (
            "https://www.linkedin.com/in/arthurbailey"
            "?miniProfileUrn=urn%3Ali%3Afsd_profile%3AACoAAAATJiU"
        )
        self.signal.social_name = "Arthur Bailey"
        self.signal.social_headline = "Chief of Staff MIMIK"
        self.signal.save()

        enrich_signal(self.signal)

        kwargs = mock_match.call_args.kwargs
        self.assertEqual(
            kwargs["linkedin_url"],
            "https://www.linkedin.com/in/arthurbailey",
        )
        self.assertEqual(kwargs["organization_name"], "MIMIK")
        self.assertEqual(kwargs["first_name"], "Arthur")
        self.assertTrue(kwargs.get("reveal_personal_emails"))

    def test_company_from_at_and_pipe_headlines(self):
        from apps.pre_event_signals.services.signal_enrichment import (
            _apollo_params_from_signal,
            _company_from_headline,
        )
        from apps.integrations.services.apollo_urls import normalize_apollo_linkedin_url

        self.assertEqual(_company_from_headline("VP Sales @ Acme"), "Acme")
        self.assertEqual(_company_from_headline("PM at Acme Inc"), "Acme Inc")
        self.assertEqual(_company_from_headline("Engineer | Acme"), "Acme")
        self.assertEqual(_company_from_headline("Chief of Staff MIMIK"), "MIMIK")
        self.assertEqual(
            normalize_apollo_linkedin_url(
                "https://www.linkedin.com/in/arthurbailey?miniProfileUrn=x"
            ),
            "https://www.linkedin.com/in/arthurbailey",
        )

        self.signal.social_headline = "Director | Contoso"
        params = _apollo_params_from_signal(self.signal)
        self.assertEqual(params["organization_name"], "Contoso")
        self.assertEqual(params["first_name"], "Jane")
        self.assertEqual(
            params["linkedin_url"],
            "https://www.linkedin.com/in/janesmith",
        )
