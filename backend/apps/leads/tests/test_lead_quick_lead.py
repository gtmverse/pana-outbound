"""Tests for POST …/leads/quick-lead/ (sync OCR + create/recapture)."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.attachments.models import Attachment
from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_card_scan_service import coerce_multipart_capture_meta
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00"
    b"\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
)

EXTRACTED_CARD = {
    "email": "quick@example.com",
    "first_name": "Quick",
    "last_name": "Scan",
    "company": "Acme",
    "job_title": "PM",
    "phone": "",
    "website": "",
    "display_name": "Quick Scan",
    "card_type": "business_card",
}


class CoerceMultipartCaptureMetaTests(SimpleTestCase):
    def test_parses_json_interested_in_and_demo_booking(self):
        meta = coerce_multipart_capture_meta(
            {
                "notes": "Met at booth",
                "event_interest_level": "hot",
                "interested_in": '["product_demo", "pricing"]',
                "decision_maker": "true",
                "demo_booking": (
                    '{"start_time": "2026-08-18T10:00:00Z",'
                    ' "end_time": "2026-08-18T10:30:00Z", "mode": "virtual"}'
                ),
            }
        )
        self.assertEqual(meta["interested_in"], ["product_demo", "pricing"])
        self.assertTrue(meta["decision_maker"])
        self.assertEqual(meta["demo_booking"]["mode"], "virtual")

    def test_invalid_json_raises(self):
        with self.assertRaises(ValueError):
            coerce_multipart_capture_meta({"interested_in": "[not-json"})


class LeadQuickLeadApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="quick-lead@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Quick Lead WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Quick Expo",
            owner=self.user,
            start_date="2026-08-01",
            end_date="2026-08-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/quick-lead/"
        self.event_url = (
            f"/api/v1/{self.workspace.id}/leads/events/"
            f"{self.event.id}/leads/quick-lead/"
        )

    def _image(self, name="card.png"):
        return SimpleUploadedFile(name, TINY_PNG, content_type="image/png")

    def _fake_attach(self, lead, **kwargs):
        return Attachment.objects.create(
            workspace=self.workspace,
            module="lead",
            module_id=str(lead.id),
            mime_type="image/png",
            type="image",
            extension_type="png",
            file_name="card.png",
            file_size=len(TINY_PNG),
            s3_key=f"mathiverse/{self.workspace.id}/lead/{lead.id}/card.png",
            created_by=self.user,
        )

    def test_rejects_missing_image(self):
        response = self.client.post(self.url, {}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("image", response.data["error"])

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_creates_lead_from_image(self, mock_ocr_cls, mock_attach):
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            EXTRACTED_CARD,
            0.91,
            "vision",
        )
        mock_attach.side_effect = self._fake_attach

        response = self.client.post(
            self.url,
            {
                "image": self._image(),
                "event_id": str(self.event.id),
                "notes": "Met at booth",
                "event_interest_level": "warm",
                "interested_in": '["product_demo"]',
                "enrich": "false",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["outcome"], "created")
        self.assertEqual(response.data["method"], "vision")
        self.assertEqual(response.data["confidence"], 0.91)
        self.assertFalse(response.data["needs_email"])
        self.assertEqual(response.data["extracted"]["email"], "quick@example.com")
        self.assertEqual(response.data["lead"]["email"], "quick@example.com")
        self.assertEqual(response.data["lead"]["notes"], "Met at booth")
        self.assertEqual(response.data["lead"]["event_interest_level"], "warm")
        self.assertEqual(response.data["lead"]["interested_in"], ["product_demo"])
        self.assertIsNotNone(response.data["attachment_id"])
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_event_scoped_url_sets_event(self, mock_ocr_cls, mock_attach):
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            EXTRACTED_CARD,
            0.8,
            "textract",
        )
        mock_attach.side_effect = self._fake_attach

        response = self.client.post(
            self.event_url,
            {"image": self._image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["event_id"], str(self.event.id))
        self.assertEqual(response.data["event_name"], "Quick Expo")
        lead = Lead.objects.get(id=response.data["lead"]["id"])
        self.assertEqual(str(lead.event_id), str(self.event.id))
        self.assertEqual(lead.source, "ocr")

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_recaptures_existing_first_name_and_company(self, mock_ocr_cls, mock_attach):
        person = Person.objects.create(
            primary_email="quick@example.com",
            full_name="Existing",
        )
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="quick@example.com",
            first_name="Quick",
            last_name="Scan",
            company="Acme",
            source="manual",
            captured_by=self.user,
        )
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            {**EXTRACTED_CARD, "job_title": "Director"},
            0.7,
            "vision",
        )
        mock_attach.side_effect = self._fake_attach

        response = self.client.post(
            self.url,
            {
                "image": self._image(),
                "event_id": str(self.event.id),
                "notes": "Saw again",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["outcome"], "recaptured")
        self.assertEqual(response.data["lead"]["id"], str(existing.id))
        existing.refresh_from_db()
        self.assertIn("Saw again", existing.notes)
        self.assertEqual(existing.job_title, "Director")
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_provisional_without_email(self, mock_ocr_cls, mock_attach):
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            {
                "email": "",
                "first_name": "No",
                "last_name": "Email",
                "company": "Co",
                "job_title": "PM",
            },
            0.6,
            "vision",
        )
        mock_attach.side_effect = self._fake_attach

        response = self.client.post(
            self.url,
            {"image": self._image(), "event_id": str(self.event.id)},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertTrue(response.data["needs_email"])
        self.assertEqual(response.data["lead"]["first_name"], "No")

    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_rejects_no_identity(self, mock_ocr_cls):
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            {"email": "", "first_name": "", "last_name": "", "company": ""},
            0.1,
            "vision",
        )
        response = self.client.post(
            self.url,
            {"image": self._image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("usable contact", response.data["error"])
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 0)

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_demo_booking_json_field(self, mock_ocr_cls, mock_attach):
        from apps.leads.models import DemoBooking

        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            EXTRACTED_CARD,
            0.9,
            "vision",
        )
        mock_attach.side_effect = self._fake_attach
        start = timezone.now().replace(hour=11, minute=0, second=0, microsecond=0)
        end = start + timedelta(minutes=30)

        response = self.client.post(
            self.url,
            {
                "image": self._image(),
                "event_id": str(self.event.id),
                "demo_booking": (
                    f'{{"start_time": "{start.isoformat()}",'
                    f' "end_time": "{end.isoformat()}", "mode": "virtual"}}'
                ),
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        lead = Lead.objects.get(id=response.data["lead"]["id"])
        booking = DemoBooking.objects.filter(lead=lead).first()
        self.assertIsNotNone(booking)
        self.assertEqual(booking.mode, "virtual")

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_rescan_and_create_show_the_booked_demo(self, mock_ocr_cls, mock_attach):
        """Scan → book a demo (the path Chili Piper confirm uses) → scanning the
        same card again, or creating the same email, returns the lead with its
        demo date instead of null."""
        from apps.leads.services.demo_booking_create import create_demo_booking_for_lead

        mock_ocr_cls.return_value.extract_from_bytes.return_value = (EXTRACTED_CARD, 0.9, "vision")
        mock_attach.side_effect = self._fake_attach

        first = self.client.post(self.url, {"image": self._image()}, format="multipart")
        self.assertEqual(first.status_code, status.HTTP_201_CREATED, first.data)
        self.assertIsNone(first.data["lead"]["contact"]["demo_booked_date"])

        lead = Lead.objects.get(id=first.data["lead"]["id"])
        start = (timezone.now() + timedelta(days=1)).replace(microsecond=0)
        create_demo_booking_for_lead(
            workspace=self.workspace,
            lead=lead,
            user=self.user,
            payload={
                "start_time": start.isoformat(),
                "end_time": (start + timedelta(minutes=30)).isoformat(),
                "source": "chili_piper",
                "mode": "chili_piper",
            },
            check_overlap=False,
        )

        again = self.client.post(self.url, {"image": self._image()}, format="multipart")
        self.assertEqual(again.status_code, status.HTTP_200_OK, again.data)
        self.assertEqual(again.data["outcome"], "recaptured")
        self.assertEqual(again.data["lead"]["id"], str(lead.id))
        contact = again.data["lead"]["contact"]
        self.assertEqual(contact["pana_lifecycle_stage"], "demo_booked")
        self.assertIsNotNone(contact["demo_booked_date"])
        self.assertIsNone(contact["demo_attended_date"])

        created = self.client.post(
            f"/api/v1/{self.workspace.id}/leads/",
            {"first_name": "Quick", "last_name": "Scan", "company": "Acme", "email": "quick@example.com"},
            format="json",
        )
        self.assertEqual(created.status_code, status.HTTP_200_OK, created.data)
        self.assertEqual(created.data["id"], str(lead.id))
        self.assertIsNotNone(created.data["contact"]["demo_booked_date"])

        # The read APIs carry the same contact block.
        lead.refresh_from_db()
        for key in (str(lead.id), lead.slug):
            detail = self.client.get(f"/api/v1/{self.workspace.id}/leads/{key}/")
            self.assertEqual(detail.status_code, status.HTTP_200_OK, detail.data)
            self.assertIsNotNone(detail.data["contact"]["demo_booked_date"])
        listed = self.client.get(f"/api/v1/{self.workspace.id}/leads/")
        self.assertEqual(listed.status_code, status.HTTP_200_OK, listed.data)
        row = next(r for r in listed.data["results"] if r["id"] == str(lead.id))
        self.assertIsNotNone(row["contact"]["demo_booked_date"])
