"""Tests for attendee pass issuance and public badge API."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.leads.services.attendee_pass import (
    build_attendee_pass_payload,
    issue_attendee_pass_for_lead,
)
from apps.leads.services.badge_qr import (
    build_badge_qr_img_html,
    embed_badge_qr_in_html,
    ensure_badge_pass_link_in_html,
    generate_qr_data_url,
)
from apps.leads.services.lead_event_attendance import log_lead_checkin
from apps.qr.utils import build_badge_public_url, build_badge_qr_public_url
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.models.workspace_public_host import (
    PublicHostServiceType,
    PublicHostStatus,
    WorkspacePublicHost,
)

User = get_user_model()


@override_settings(SHARE_DOMAIN="share.example.com")
class AttendeePassServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="pass-owner@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Pass WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            start_date="2026-09-10",
            end_date="2026-09-11",
            venue_name="Hall A",
            city="Austin",
        )
        self.person = Person.objects.create(
            primary_email="alex@example.com",
            full_name="Alex Rivera",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            event=self.event,
            first_name="Alex",
            last_name="Rivera",
            email="alex@example.com",
            source="form",
        )

    def test_build_badge_public_url(self):
        event_id = str(self.event.id)
        self.assertEqual(
            build_badge_public_url(event_id, "AB12CD34"),
            f"https://share.example.com/badge/{event_id}/AB12CD34",
        )

    def test_badge_url_uses_workspace_custom_domain(self):
        WorkspacePublicHost.objects.create(
            workspace=self.workspace,
            hostname="events.acme.com",
            service_type=PublicHostServiceType.SHARE,
            status=PublicHostStatus.ACTIVE,
            is_primary=True,
        )
        payload = build_attendee_pass_payload(self.lead)
        self.assertEqual(
            payload["badge_url"],
            f"https://events.acme.com/badge/{self.event.id}/{self.lead.slug}",
        )

    def test_badge_url_uses_workspace_subdomain(self):
        self.workspace.slug = "acme"
        self.workspace.subdomain_enabled = True
        self.workspace.save(update_fields=["slug", "subdomain_enabled", "updated_at"])
        payload = build_attendee_pass_payload(self.lead)
        self.assertEqual(
            payload["badge_url"],
            f"https://acme.share.example.com/badge/{self.event.id}/{self.lead.slug}",
        )

    def test_build_badge_qr_public_url(self):
        self.assertIn(
            f"/api/public/badges/{self.event.id}/{self.lead.slug}/qr/",
            build_badge_qr_public_url(str(self.event.id), self.lead.slug),
        )

    def test_generate_qr_data_url(self):
        event_id = str(self.event.id)
        data_url = generate_qr_data_url(
            f"https://share.example.com/badge/{event_id}/AB12CD34"
        )
        self.assertTrue(data_url.startswith("data:image/png;base64,"))

    def test_build_attendee_pass_payload(self):
        payload = build_attendee_pass_payload(self.lead)
        self.assertEqual(payload["badge_slug"], self.lead.slug)
        self.assertEqual(payload["event_id"], str(self.event.id))
        self.assertIn("/badge/", payload["badge_url"])
        self.assertEqual(payload["attendee_name"], "Alex Rivera")
        self.assertEqual(payload["event"]["name"], "Summit 2026")

    def test_public_badge_api_includes_clean_badge_design(self):
        self.event.badge_design = {
            "preset": "midnight",
            "accent": "#FF0066",
            "header": {"style": "image", "image_url": "javascript:alert(1)"},
            "texts": {"admit": "VIP access", "scan": "<script>"},
            "roles": {"speaker": {"label": "Keynote", "color": "red"}, "hacker": {"label": "x"}},
            "show": {"lanyard": False, "seal": "no"},
            "print": {"size": "4x3"},
            "unknown": 1,
        }
        self.event.save(update_fields=["badge_design"])
        resp = APIClient().get(f"/api/public/badges/{self.event.id}/{self.lead.slug}/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        design = resp.data["event"]["badge_design"]
        self.assertEqual(design["preset"], "midnight")
        self.assertEqual(design["accent"], "#ff0066")
        self.assertEqual(design["header"], {"style": "image"})  # unsafe URL dropped
        self.assertEqual(design["texts"], {"admit": "VIP access", "scan": "<script>"})
        self.assertEqual(design["roles"], {"speaker": {"label": "Keynote"}})
        self.assertEqual(design["show"], {"lanyard": False})
        self.assertEqual(design["print"], {"size": "4x3"})
        self.assertNotIn("unknown", design)

    def test_badge_design_is_empty_by_default(self):
        payload = build_attendee_pass_payload(self.lead, require_eligibility=False)
        self.assertEqual(payload["event"]["badge_design"], {})

    def test_no_pass_for_sponsored_event(self):
        self.event.custom_fields_data = {"event_participation": "sponsored"}
        self.event.save(update_fields=["custom_fields_data"])
        self.lead.refresh_from_db()
        # Clear cached FK so payload reloads event with sponsored flag
        self.lead.event = self.event
        self.assertEqual(build_attendee_pass_payload(self.lead), {})

    def test_no_pass_for_non_registrant(self):
        self.lead.source = "manual"
        self.lead.event_lead_source = ""
        self.lead.save(update_fields=["source", "event_lead_source", "updated_at"])
        self.assertEqual(build_attendee_pass_payload(self.lead), {})

    def test_pass_for_owned_event_registrant(self):
        self.event.custom_fields_data = {"event_participation": "owned"}
        self.event.save(update_fields=["custom_fields_data"])
        self.lead.event = self.event
        payload = build_attendee_pass_payload(self.lead)
        self.assertIn("badge_url", payload)

    @patch("apps.emails.services.trigger_service.on_event_registration")
    def test_issue_skips_pass_for_sponsored_event(self, mock_send):
        self.event.custom_fields_data = {"event_participation": "sponsored"}
        self.event.save(update_fields=["custom_fields_data"])
        self.lead.event = self.event
        payload = issue_attendee_pass_for_lead(
            self.lead,
            workspace=self.workspace,
        )
        self.assertEqual(payload, {})
        mock_send.assert_not_called()

    @patch("apps.emails.services.trigger_service.on_event_registration")
    def test_issue_attendee_pass_sends_registration_email(self, mock_send):
        mock_send.return_value = [{"result": {"id": "email-123"}}]
        payload = issue_attendee_pass_for_lead(
            self.lead,
            workspace=self.workspace,
        )
        self.assertIn("badge_url", payload)
        mock_send.assert_called_once()
        args = mock_send.call_args[0]
        self.assertEqual(args[0].id, self.event.id)
        self.assertEqual(args[1]["email"], "alex@example.com")
        self.assertIn("badge_qr_url", args[1])
        self.assertIn("badge_qr_html", args[1])
        self.assertIn("badge_pass_html", args[1])
        self.assertIn("badge_link_html", args[1])
        self.assertIn("cid:attendee-pass-qr", args[1]["badge_qr_html"])
        self.assertIn("/badge/", args[1]["badge_url"])
        self.assertIn("View your check-in pass", args[1]["badge_pass_html"])
        self.assertTrue(
            LeadActivity.objects.filter(
                lead=self.lead,
                action="event_registration_email",
            ).exists()
        )

    @patch("apps.emails.services.trigger_service.on_event_registration")
    def test_issue_attendee_pass_does_not_mark_sent_without_delivery(self, mock_send):
        mock_send.return_value = []
        issue_attendee_pass_for_lead(self.lead, workspace=self.workspace)
        mock_send.assert_called_once()
        self.assertFalse(
            LeadActivity.objects.filter(
                lead=self.lead,
                action="event_registration_email",
            ).exists()
        )

    @patch("apps.emails.services.trigger_service.on_event_registration")
    def test_issue_attendee_pass_skips_duplicate_registration_email(self, mock_send):
        mock_send.return_value = [{"result": {"id": "email-123"}}]
        issue_attendee_pass_for_lead(self.lead, workspace=self.workspace)
        issue_attendee_pass_for_lead(self.lead, workspace=self.workspace)
        mock_send.assert_called_once()
        self.assertTrue(
            LeadActivity.objects.filter(
                lead=self.lead,
                action="event_registration_email",
            ).exists()
        )

    def test_public_badge_qr_api_returns_png(self):
        client = APIClient()
        url = f"/api/public/badges/{self.event.id}/{self.lead.slug}/qr/"
        resp = client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp["Content-Type"], "image/png")
        self.assertTrue(resp.content.startswith(b"\x89PNG"))

    def test_public_badge_unavailable_for_non_registrant(self):
        self.lead.source = "manual"
        self.lead.save(update_fields=["source", "updated_at"])
        client = APIClient()
        url = f"/api/public/badges/{self.event.id}/{self.lead.slug}/"
        resp = client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_embed_badge_qr_wraps_plain_url_in_img(self):
        event_id = str(self.event.id)
        qr_url = f"https://api.example.com/api/public/badges/{event_id}/AB12CD34/qr/"
        html = f"<p>Your pass: {qr_url}</p>"
        badge_url = f"https://share.example.com/badge/{event_id}/AB12CD34"
        fixed = embed_badge_qr_in_html(
            html,
            {
                "badge_qr_url": qr_url,
                "badge_url": badge_url,
                "badge_qr_html": build_badge_qr_img_html("cid:attendee-pass-qr"),
            },
        )
        self.assertIn('src="cid:attendee-pass-qr"', fixed)
        self.assertIn("View your check-in pass", fixed)
        self.assertIn(badge_url, fixed)
        self.assertNotIn(qr_url, fixed)

    def test_embed_badge_qr_strips_naked_cid_text(self):
        event_id = str(self.event.id)
        badge_url = f"https://share.example.com/badge/{event_id}/AB12CD34"
        html = "<p>Registration Confirmed!</p><p>cid:attendee-pass-qr</p>"
        fixed = embed_badge_qr_in_html(
            html,
            {"badge_url": badge_url},
        )
        self.assertNotIn("cid:attendee-pass-qr</p>", fixed)
        self.assertIn("View your check-in pass", fixed)
        self.assertEqual(fixed.count("View your check-in pass"), 1)

    def test_embed_badge_qr_does_not_append_pass_to_unrelated_html(self):
        badge_url = f"https://share.example.com/badge/{self.event.id}/AB12CD34"
        html = "<p>Hi Sample Lead, thanks for your interest in Demo account.</p>"
        fixed = embed_badge_qr_in_html(html, {"badge_url": badge_url})
        self.assertEqual(fixed, html)
        self.assertNotIn("Your check-in pass", fixed)

    def test_ensure_badge_pass_link_injects_when_missing(self):
        event_id = str(self.event.id)
        badge_url = f"https://share.example.com/badge/{event_id}/AB12CD34"
        html = '<img src="cid:attendee-pass-qr" alt="Check-in QR code" />'
        fixed = ensure_badge_pass_link_in_html(html, badge_url)
        self.assertIn(f'href="{badge_url}"', fixed)
        self.assertIn("Can't see the QR code", fixed)

    def test_public_badge_api_returns_pass(self):
        client = APIClient()
        url = f"/api/public/badges/{self.event.id}/{self.lead.slug}/"
        resp = client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["badge_slug"], self.lead.slug)
        self.assertEqual(resp.data["event_id"], str(self.event.id))
        self.assertEqual(resp.data["attendee_name"], "Alex Rivera")
        self.assertEqual(resp.data["event"]["name"], "Summit 2026")

    def test_public_badge_api_404_for_unknown_slug(self):
        client = APIClient()
        resp = client.get(f"/api/public/badges/{self.event.id}/ZZZZZZZZ/")
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_public_badge_api_404_when_event_mismatch(self):
        other = Event.objects.create(
            workspace=self.workspace,
            name="Other",
            owner=self.user,
            start_date="2026-10-01",
            end_date="2026-10-01",
        )
        client = APIClient()
        resp = client.get(f"/api/public/badges/{other.id}/{self.lead.slug}/")
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_log_lead_checkin_creates_activity_once(self):
        log_lead_checkin(self.lead, user=self.user)
        rows = LeadActivity.objects.filter(lead=self.lead, action="event_checkin")
        self.assertEqual(rows.count(), 1)
        self.assertIn("Checked in", rows.first().details)

        log_lead_checkin(self.lead, user=self.user)
        self.assertEqual(
            LeadActivity.objects.filter(lead=self.lead, action="event_checkin").count(),
            1,
        )

    def test_log_lead_checkin_skips_without_event(self):
        self.lead.event = None
        self.lead.save(update_fields=["event"])
        log_lead_checkin(self.lead, user=self.user)
        self.assertFalse(
            LeadActivity.objects.filter(lead=self.lead, action="event_checkin").exists()
        )

    def test_lookup_and_checkin_api_return_checked_in_status(self):
        client = APIClient()
        client.force_authenticate(user=self.user)
        lookup_url = f"/api/v1/{self.workspace.id}/qrcodes/scans/lookup/"
        checkin_url = f"/api/v1/{self.workspace.id}/qrcodes/checkin/"

        lookup = client.post(
            lookup_url,
            {"event_id": str(self.event.id), "slug": self.lead.slug},
            format="json",
        )
        self.assertEqual(lookup.status_code, status.HTTP_200_OK)
        self.assertEqual(lookup.data["lead_id"], str(self.lead.id))
        self.assertFalse(lookup.data["checked_in"])

        first = client.post(
            checkin_url,
            {"lead_id": str(self.lead.id), "action": "checkin"},
            format="json",
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertTrue(first.data["checked_in"])
        self.assertFalse(first.data["already_checked_in"])

        second = client.post(
            checkin_url,
            {"lead_id": str(self.lead.id), "action": "checkin"},
            format="json",
        )
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertTrue(second.data["already_checked_in"])

        lookup2 = client.post(
            lookup_url,
            {"event_id": str(self.event.id), "slug": self.lead.slug},
            format="json",
        )
        self.assertTrue(lookup2.data["checked_in"])
