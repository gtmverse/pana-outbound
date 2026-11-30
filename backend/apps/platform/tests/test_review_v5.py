"""Unresolvable agent URLs are rejected, and serializer nits stay readable."""

import socket
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.services.discovery_validate import PageEvidence
from apps.platform.models.agent import AgentIngestAudit
from apps.platform.models.event_directory import EventDirectoryEntry
from apps.platform.services.agent_ingest import ingest_event, serializer_errors
from apps.platform.services.service_tokens import create_service_token

User = get_user_model()


def _page(url="https://example.com/acme-summit"):
    return PageEvidence(
        url_original=url,
        url_final=url,
        title="Acme Summit",
        text="Acme Summit takes place in Berlin in June 2027.",
        text_excerpt="Acme Summit Berlin June 2027",
        http_status=200,
    )


class SerializerCleanupTests(TestCase):
    def test_bad_source_item_uses_the_list_index(self):
        errors = serializer_errors(
            {
                "name": "Acme Summit",
                "event_url": "https://example.com/acme",
                "sources": ["https://example.com/acme", 12],
            }
        )
        self.assertIn("sources[1]: Not a valid string.", errors)

    @patch("apps.platform.services.agent_ingest.fetch_discovery_page")
    def test_blank_confidence_is_stored_as_none(self, fetch):
        fetch.return_value = _page()
        outcome = ingest_event(
            {
                "name": "Acme Summit",
                "event_url": "https://example.com/acme-summit",
                "confidence": "",
            },
            discovery_job=None,
        )
        self.assertEqual(outcome["status"], "created", outcome)
        entry = EventDirectoryEntry.objects.get(id=outcome["id"])
        self.assertIsNone((entry.payload or {}).get("agent_confidence"))


@override_settings(EXTERNAL_AGENT_INGEST_ENABLED=True)
class UnresolvableIngestTests(TestCase):
    def test_missing_domain_is_rejected_and_the_other_event_is_created(self):
        user = User.objects.create_user(email="dns-v5@example.com", password="pass12345")
        record, raw = create_service_token(
            name="dns",
            scopes=["directory:ingest"],
            created_by=user,
        )

        def fake_addr(host, *args, **kwargs):
            if host == "missing.example":
                raise socket.gaierror("no such host")
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.215.14", 0))]

        def fake_request(method, url, **kwargs):
            resp = MagicMock()
            resp.status_code = 200
            resp.url = url
            resp.headers = {}
            resp.text = (
                "<html><title>Acme Summit</title>"
                "Acme Summit takes place in Berlin in June 2027.</html>"
            )
            return resp

        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
        with patch("apps.events.services.discovery_validate.socket.getaddrinfo", side_effect=fake_addr):
            with patch("apps.events.services.discovery_validate.requests.request", side_effect=fake_request):
                response = client.post(
                    "/api/v1/platform/event-directory/ingest/",
                    {
                        "events": [
                            {"name": "Gone Summit", "event_url": "https://missing.example/gone"},
                            {"name": "Acme Summit", "event_url": "https://example.com/acme-summit"},
                        ]
                    },
                    format="json",
                )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["results"][0]["status"], "rejected")
        self.assertEqual(response.data["results"][0]["errors"], ["event_url host does not resolve."])
        self.assertEqual(response.data["results"][1]["status"], "created")
        self.assertFalse(EventDirectoryEntry.objects.filter(name="Gone Summit").exists())
        audit = AgentIngestAudit.objects.filter(token=record, kind="ingest").latest("created_at")
        self.assertEqual(audit.status, AgentIngestAudit.STATUS_DONE)
