"""Tests for bulk card scan OCR → lead create/recapture + asset attach."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.attachments.models import Attachment
from apps.events.models import Event
from apps.leads.models import Lead, LeadAssetGroup, Person
from apps.leads.models.card_scan import LeadCardScanBatch, LeadCardScanItem
from apps.leads.services.lead_card_scan_service import (
    BUSINESS_CARDS_GROUP_NAME,
    attach_card_image_to_lead,
    create_or_recapture_from_extracted,
    process_scan_item,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00"
    b"\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
)


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class LeadCardScanServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="bulk-scan@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Bulk Scan WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Expo 2026",
            owner=self.user,
            start_date="2026-07-01",
            end_date="2026-07-02",
        )

    @patch("apps.leads.services.lead_card_scan_service.upload_card_image_bytes")
    def test_attach_card_image_creates_group_and_attachment(self, mock_upload):
        mock_upload.return_value = (
            f"mathiverse/{self.workspace.id}/lead/x/attachments/g/card.jpg"
        )
        person = Person.objects.create(
            primary_email="attach@example.com",
            full_name="Attach Lead",
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="attach@example.com",
            first_name="Attach",
            source="ocr",
            captured_by=self.user,
        )
        with patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"}):
            attachment = attach_card_image_to_lead(
                lead,
                document_bytes=TINY_PNG,
                content_type="image/png",
                filename="card.png",
                user=self.user,
            )

        self.assertEqual(attachment.module, "lead")
        self.assertEqual(attachment.module_id, str(lead.id))
        self.assertIsNotNone(attachment.lead_asset_group_id)
        group = LeadAssetGroup.objects.get(id=attachment.lead_asset_group_id)
        self.assertEqual(group.name, BUSINESS_CARDS_GROUP_NAME)
        mock_upload.assert_called_once()

    def test_create_lead_from_extracted(self):
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "newscan@example.com",
                "first_name": "New",
                "last_name": "Scan",
                "company": "Acme",
                "job_title": "PM",
            },
            user=self.user,
            enrich=False,
        )
        self.assertEqual(outcome, "created")
        self.assertEqual(lead.email, "newscan@example.com")
        self.assertEqual(lead.source, "ocr")
        self.assertEqual(lead.company, "Acme")
        # Workspace default is "new" (not model default "qualified").
        self.assertEqual(lead.status, "new")

    def test_create_honors_capture_status(self):
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "status-scan@example.com",
                "first_name": "Status",
                "last_name": "Scan",
                "company": "Acme",
            },
            user=self.user,
            enrich=False,
            capture_fields={"status": "contacted"},
        )
        self.assertEqual(outcome, "created")
        self.assertEqual(lead.status, "contacted")

    def test_create_honors_capture_source(self):
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "source-scan@example.com",
                "first_name": "Source",
                "last_name": "Scan",
                "company": "Acme",
            },
            user=self.user,
            enrich=False,
            capture_fields={"source": "business_card", "status": "new"},
        )
        self.assertEqual(outcome, "created")
        self.assertEqual(lead.source, "business_card")
        self.assertEqual(lead.status, "new")

    def test_create_applies_notes_and_interest(self):
        assignee = User.objects.create_user(
            email="assignee-scan@test.com",
            password="secret123",
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=assignee,
            role="member",
            is_active=True,
        )
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "annotated@example.com",
                "first_name": "Ann",
                "last_name": "Otate",
                "company": "Acme",
            },
            user=self.user,
            enrich=False,
            notes="Met at booth",
            event_interest_level="hot",
            capture_fields={
                "interested_in": ["product_demo", "pricing"],
                "decision_role": "decision_maker",
                "purchase_timeline": "0_30_days",
                "preferred_contact_method": "whatsapp",
                "next_action": "call",
                "consent_given": True,
                "assigned_to_id": str(assignee.id),
                "next_follow_up_date": "2026-08-04",
            },
        )
        self.assertEqual(outcome, "created")
        lead.refresh_from_db()
        self.assertEqual(lead.notes, "Met at booth")
        self.assertEqual(lead.event_interest_level, "hot")
        self.assertEqual(lead.interested_in, ["product_demo", "pricing"])
        self.assertEqual(lead.decision_role, "decision_maker")
        self.assertTrue(lead.decision_maker)
        self.assertEqual(lead.purchase_timeline, "0_30_days")
        self.assertEqual(lead.preferred_contact_method, "whatsapp")
        self.assertEqual(lead.next_action, "call")
        self.assertTrue(lead.consent_given)
        self.assertIsNotNone(lead.consent_at)
        self.assertEqual(str(lead.assigned_to_id), str(assignee.id))
        self.assertIsNotNone(lead.next_follow_up_date)
        self.assertEqual(lead.next_follow_up_date.date().isoformat(), "2026-08-04")

    def test_create_attaches_optional_demo_booking_from_capture(self):
        from django.utils import timezone

        from apps.leads.models import DemoBooking

        start = timezone.now().replace(hour=11, minute=0, second=0, microsecond=0)
        end = start + timezone.timedelta(minutes=30)
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "ocr-demo@example.com",
                "first_name": "Ocr",
                "last_name": "Demo",
                "company": "Acme",
            },
            user=self.user,
            enrich=False,
            capture_fields={
                "demo_booking": {
                    "start_time": start.isoformat(),
                    "end_time": end.isoformat(),
                    "mode": "virtual",
                    "notes": "Quick save demo",
                }
            },
        )
        self.assertEqual(outcome, "created")
        booking = DemoBooking.objects.filter(lead=lead).first()
        self.assertIsNotNone(booking)
        self.assertEqual(booking.mode, "virtual")
        self.assertEqual(booking.notes, "Quick save demo")
        lead.refresh_from_db()
        self.assertEqual(lead.source, "ocr")
        self.assertEqual(lead.demo_booking_id, str(booking.id))

    def test_recapture_appends_notes_fills_empty_interest(self):
        person = Person.objects.create(
            primary_email="recap-notes@example.com",
            full_name="Recap Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="recap-notes@example.com",
            first_name="Recap",
            company="Acme",
            notes="Already had notes",
            event_interest_level=None,
            source="manual",
            captured_by=self.user,
        )
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "recap-notes@example.com",
                "first_name": "Recap",
                "company": "Acme",
            },
            user=self.user,
            enrich=False,
            notes="Second visit",
            event_interest_level="warm",
        )
        self.assertEqual(outcome, "recaptured")
        self.assertEqual(lead.id, existing.id)
        lead.refresh_from_db()
        self.assertIn("Already had notes", lead.notes)
        self.assertIn("Second visit", lead.notes)
        self.assertEqual(lead.event_interest_level, "warm")

        # Interest already set — do not overwrite on next recapture
        lead2, _ = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={"first_name": "Recap", "company": "Acme"},
            user=self.user,
            enrich=False,
            notes="",
            event_interest_level="hot",
        )
        lead2.refresh_from_db()
        self.assertEqual(lead2.event_interest_level, "warm")

    def test_recapture_unions_interested_in_fills_empty_timeline(self):
        person = Person.objects.create(
            primary_email="recap-qual@example.com",
            full_name="Qual Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="recap-qual@example.com",
            first_name="Qual",
            company="Acme",
            interested_in=["pricing"],
            purchase_timeline=None,
            decision_role="influencer",
            source="manual",
            captured_by=self.user,
        )
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={"first_name": "Qual", "company": "Acme"},
            user=self.user,
            enrich=False,
            capture_fields={
                "interested_in": ["product_demo"],
                "purchase_timeline": "1_3_months",
                "decision_role": "decision_maker",
            },
        )
        self.assertEqual(outcome, "recaptured")
        self.assertEqual(lead.id, existing.id)
        lead.refresh_from_db()
        self.assertEqual(set(lead.interested_in), {"pricing", "product_demo"})
        self.assertEqual(lead.purchase_timeline, "1_3_months")
        # Existing decision_role kept on fill-empty-only
        self.assertEqual(lead.decision_role, "influencer")

    def test_create_stores_additional_phones_emails_and_address(self):
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "multi@example.com",
                "emails": [
                    {"value": "multi@example.com", "label": "work"},
                    {"value": "alt@example.com", "label": "personal"},
                ],
                "phones": [
                    {
                        "value": "+91 98765 43210 / +91 90000 00002",
                        "type": "mobile",
                    },
                    {"value": "022-1234 5678", "type": "landline"},
                ],
                "phone": "+91 98765 43210",
                "first_name": "Multi",
                "last_name": "Contact",
                "company": "Acme",
                "address": {
                    "street": "1 Main St",
                    "city": "Mumbai",
                    "state": "MH",
                    "country": "India",
                    "raw": "1 Main St, Mumbai, MH, India",
                },
            },
            user=self.user,
            enrich=False,
        )
        self.assertEqual(outcome, "created")
        lead.refresh_from_db()
        self.assertEqual(lead.email, "multi@example.com")
        self.assertTrue(lead.phone)
        self.assertEqual(len(lead.additional_emails), 1)
        self.assertEqual(lead.additional_emails[0]["value"], "alt@example.com")
        self.assertGreaterEqual(len(lead.additional_phones), 2)
        self.assertEqual(lead.city, "Mumbai")
        self.assertIn("1 Main St", lead.address)

    def test_recapture_matches_identity_and_keeps_stored_spelling(self):
        person = Person.objects.create(
            primary_email="existing@example.com",
            full_name="Existing Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="existing@example.com",
            first_name="Existing",
            last_name="Lead",
            company="Keep Me",
            job_title="",
            source="manual",
            captured_by=self.user,
        )
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "existing@example.com",
                "first_name": "EXISTING",
                "last_name": "lead",
                "company": "  keep   me ",
                "job_title": "Engineer",
            },
            user=self.user,
            enrich=False,
        )
        self.assertEqual(outcome, "recaptured")
        self.assertEqual(lead.id, existing.id)
        lead.refresh_from_db()
        self.assertEqual(lead.company, "Keep Me")
        self.assertEqual(lead.first_name, "Existing")
        self.assertEqual(lead.job_title, "Engineer")
        self.assertEqual(Lead.objects.filter(event=self.event).count(), 1)

    def test_same_email_other_company_is_a_new_lead(self):
        person = Person.objects.create(
            primary_email="existing@example.com", full_name="Existing Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace, person=person, event=self.event,
            email="existing@example.com", first_name="Existing", company="Keep Me",
            source="manual", captured_by=self.user,
        )
        lead, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "existing@example.com",
                "first_name": "Existing",
                "company": "New Employer",
            },
            user=self.user,
            enrich=False,
        )
        self.assertEqual(outcome, "created")
        self.assertNotEqual(lead.id, existing.id)
        existing.refresh_from_db()
        self.assertEqual(existing.company, "Keep Me")

    def test_card_without_company_is_rejected(self):
        from apps.leads.services.lead_card_scan_service import SCAN_COMPANY_REQUIRED

        with self.assertRaisesMessage(ValueError, SCAN_COMPANY_REQUIRED):
            create_or_recapture_from_extracted(
                workspace_id=self.workspace.id,
                event=self.event,
                extracted={"email": "nocompany@example.com", "first_name": "No"},
                user=self.user,
                enrich=False,
            )
        self.assertFalse(Lead.objects.filter(email="nocompany@example.com").exists())

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.download_item_bytes")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_process_scan_item_creates_lead(
        self, mock_ocr_cls, mock_download, mock_attach
    ):
        mock_download.return_value = TINY_PNG
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            {
                "email": "ocr-item@example.com",
                "first_name": "Ocr",
                "last_name": "Item",
                "company": "Co",
                "job_title": "",
                "phone": "",
                "website": "",
                "display_name": "Ocr Item",
                "card_type": "business_card",
            },
            0.91,
            "vision",
        )

        batch = LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            event=self.event,
            enrich=False,
            created_by=self.user,
        )
        item = LeadCardScanItem.objects.create(
            batch=batch,
            status=LeadCardScanItem.Status.PENDING,
            original_filename="card.jpg",
            content_type="image/jpeg",
            file_size=len(TINY_PNG),
            s3_key="mathiverse/ws/lead-card-scans/attachments/general/x.jpg",
            notes="From booth A",
            event_interest_level="warm",
            capture_fields={
                "interested_in": ["partnership"],
                "company_size": "smb",
            },
        )

        def _fake_attach(lead, **kwargs):
            return Attachment.objects.create(
                workspace=self.workspace,
                module="lead",
                module_id=str(lead.id),
                mime_type="image/jpeg",
                type="image",
                extension_type="jpg",
                file_name="card.jpg",
                file_size=10,
                s3_key=f"mathiverse/{self.workspace.id}/lead/{lead.id}/card.jpg",
                created_by=self.user,
            )

        mock_attach.side_effect = _fake_attach

        result = process_scan_item(str(item.id))
        item.refresh_from_db()
        batch.refresh_from_db()

        self.assertEqual(result["status"], "completed")
        self.assertEqual(item.status, LeadCardScanItem.Status.COMPLETED)
        self.assertEqual(item.outcome, LeadCardScanItem.Outcome.CREATED)
        self.assertIsNotNone(item.lead_id)
        self.assertEqual(item.lead.email, "ocr-item@example.com")
        self.assertEqual(item.lead.notes, "From booth A")
        self.assertEqual(item.lead.event_interest_level, "warm")
        self.assertEqual(item.lead.interested_in, ["partnership"])
        self.assertEqual(item.lead.company_size, "smb")
        self.assertEqual(batch.stats.get("created"), 1)
        self.assertIsNotNone(item.attachment_id)
        mock_attach.assert_called_once()

    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    @patch("apps.leads.services.lead_card_scan_service.download_item_bytes")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_process_scan_item_creates_provisional_without_email(
        self, mock_ocr_cls, mock_download, mock_attach
    ):
        mock_download.return_value = TINY_PNG
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            {
                "email": "",
                "first_name": "No",
                "last_name": "Email",
                "company": "Co",
            },
            0.5,
            "vision",
        )
        batch = LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            enrich=False,
        )
        item = LeadCardScanItem.objects.create(
            batch=batch,
            s3_key="mathiverse/ws/x.jpg",
            content_type="image/jpeg",
        )

        def _fake_attach(lead, **kwargs):
            return Attachment.objects.create(
                workspace=self.workspace,
                module="lead",
                module_id=str(lead.id),
                mime_type="image/jpeg",
                type="image",
                extension_type="jpg",
                file_name="card.jpg",
                file_size=10,
                s3_key=f"mathiverse/{self.workspace.id}/lead/{lead.id}/card.jpg",
                created_by=self.user,
            )

        mock_attach.side_effect = _fake_attach

        with patch(
            "apps.leads.tasks.enrich_lead_full_async.delay"
        ) as mock_enrich:
            result = process_scan_item(str(item.id))
            mock_enrich.assert_called_once()

        item.refresh_from_db()
        self.assertEqual(result["status"], "completed")
        self.assertEqual(item.status, LeadCardScanItem.Status.COMPLETED)
        self.assertIsNotNone(item.lead_id)
        self.assertFalse(item.lead.email)
        self.assertEqual(item.lead.first_name, "No")
        self.assertTrue((item.lead.raw_payload or {}).get("needs_email"))

    @patch("apps.leads.services.lead_card_scan_service.download_item_bytes")
    @patch("apps.leads.services.lead_card_scan_service.LeadOcrService")
    def test_process_scan_item_skips_without_identity(self, mock_ocr_cls, mock_download):
        mock_download.return_value = TINY_PNG
        mock_ocr_cls.return_value.extract_from_bytes.return_value = (
            {
                "email": "",
                "first_name": "",
                "last_name": "",
                "company": "",
            },
            0.2,
            "vision",
        )
        batch = LeadCardScanBatch.objects.create(
            workspace=self.workspace,
            created_by=self.user,
        )
        item = LeadCardScanItem.objects.create(
            batch=batch,
            s3_key="mathiverse/ws/x.jpg",
            content_type="image/jpeg",
        )
        result = process_scan_item(str(item.id))
        item.refresh_from_db()
        self.assertEqual(result["status"], "skipped")
        self.assertEqual(result.get("reason"), "no_identity")
        self.assertEqual(item.status, LeadCardScanItem.Status.SKIPPED)
        self.assertIsNone(item.lead_id)

    def test_provisional_lead_keeps_its_identity_after_email(self):
        """An email found later that another lead already uses does not merge
        the two: First Name + Company differ, so they are different leads."""
        from apps.leads.services.lead_provisional import (
            mark_lead_needs_email,
            resolve_provisional_lead_after_email,
        )

        existing_person = Person.objects.create(
            primary_email="known@example.com",
            full_name="Known Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=existing_person,
            event=self.event,
            email="known@example.com",
            first_name="Known",
            company="Keep Co",
            source="manual",
            captured_by=self.user,
        )
        provisional, outcome = create_or_recapture_from_extracted(
            workspace_id=self.workspace.id,
            event=self.event,
            extracted={
                "email": "",
                "first_name": "Prov",
                "last_name": "Lead",
                "company": "New Co",
                "job_title": "PM",
            },
            user=self.user,
            enrich=False,
        )
        self.assertEqual(outcome, "created")
        self.assertTrue((provisional.raw_payload or {}).get("needs_email"))
        provisional.email = "known@example.com"
        provisional.save(update_fields=["email", "updated_at"])
        mark_lead_needs_email(provisional)

        survivor = resolve_provisional_lead_after_email(provisional)
        self.assertEqual(survivor.id, provisional.id)
        self.assertTrue(Lead.objects.filter(id=existing.id).exists())
        existing.refresh_from_db()
        self.assertEqual(existing.company, "Keep Co")
        self.assertFalse((survivor.raw_payload or {}).get("needs_email"))
        # The email belongs to Known Lead's person; Prov keeps its own.
        survivor.person.refresh_from_db()
        self.assertIsNone(survivor.person.primary_email)
        self.assertNotEqual(survivor.person_id, existing_person.id)

    def test_provisional_lead_without_identity_merges_on_email(self):
        """No First Name + Company: email is still how the lead is matched."""
        from apps.leads.services.lead_provisional import (
            mark_lead_needs_email,
            resolve_provisional_lead_after_email,
        )

        existing_person = Person.objects.create(
            primary_email="known@example.com", full_name="Known Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace, person=existing_person, event=self.event,
            email="known@example.com", first_name="Known", company="Keep Co",
            source="manual", captured_by=self.user,
        )
        provisional = Lead.objects.create(
            workspace=self.workspace, person=Person.objects.create(full_name=""),
            event=self.event, email="known@example.com", first_name="",
            company="", job_title="PM", source="ocr", captured_by=self.user,
        )
        mark_lead_needs_email(provisional)

        survivor = resolve_provisional_lead_after_email(provisional)
        self.assertEqual(survivor.id, existing.id)
        survivor.refresh_from_db()
        self.assertEqual(survivor.job_title, "PM")
        self.assertFalse(Lead.objects.filter(id=provisional.id).exists())


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class LeadBulkOcrApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="bulk-api@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Bulk API WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="API Event",
            owner=self.user,
            start_date="2026-08-01",
            end_date="2026-08-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/bulk-ocr/"

    @patch("apps.leads.services.lead_card_scan_service.process_scan_item")
    @patch("apps.leads.services.lead_card_scan_service.upload_card_image_bytes")
    def test_create_batch_returns_202(self, mock_upload, mock_process):
        mock_upload.return_value = "mathiverse/ws/lead-card-scans/x.jpg"
        mock_process.return_value = {"status": "completed"}

        upload = SimpleUploadedFile(
            "card.png",
            TINY_PNG,
            content_type="image/png",
        )
        response = self.client.post(
            self.url,
            {
                "images": upload,
                "event_id": str(self.event.id),
                "enrich": "false",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        self.assertIn("id", response.data)
        self.assertFalse(response.data.get("enrich"))
        batch_id = response.data["id"]
        self.assertTrue(
            LeadCardScanBatch.objects.filter(
                id=batch_id, workspace=self.workspace
            ).exists()
        )

        detail = self.client.get(
            f"/api/v1/{self.workspace.id}/leads/bulk-ocr/{batch_id}/"
        )
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertEqual(len(detail.data.get("items") or []), 1)

    def test_rejects_empty_batch(self):
        response = self.client.post(self.url, {}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class LeadBulkOcrPresignApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="bulk-presign@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Bulk Presign WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Presign Event",
            owner=self.user,
            start_date="2026-08-01",
            end_date="2026-08-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.presign_url = (
            f"/api/v1/{self.workspace.id}/leads/bulk-ocr/presign/"
        )

    @patch("apps.leads.services.lead_card_scan_service.get_s3_client")
    @patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"})
    def test_presign_returns_upload_urls(self, mock_get_s3):
        mock_s3 = mock_get_s3.return_value
        mock_s3.generate_presigned_url.return_value = (
            "https://s3.example.com/put?X-Amz-Signature=abc"
        )

        response = self.client.post(
            self.presign_url,
            {
                "files": [
                    {
                        "filename": "card1.png",
                        "content_type": "image/png",
                        "file_size": len(TINY_PNG),
                    },
                    {
                        "filename": "card2.jpg",
                        "content_type": "image/jpeg",
                        "file_size": 1024,
                    },
                ],
                "event_id": str(self.event.id),
                "enrich": False,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIn("batch", response.data)
        self.assertIn("uploads", response.data)
        self.assertEqual(len(response.data["uploads"]), 2)
        self.assertFalse(response.data["batch"].get("enrich"))
        for upload in response.data["uploads"]:
            self.assertIn("item_id", upload)
            self.assertIn("upload_url", upload)
            self.assertIn("s3_key", upload)
            self.assertIn("content_type", upload)

        batch_id = response.data["batch"]["id"]
        items = list(
            LeadCardScanItem.objects.filter(batch_id=batch_id).order_by(
                "created_at"
            )
        )
        self.assertEqual(len(items), 2)
        self.assertTrue(
            all(
                i.status == LeadCardScanItem.Status.AWAITING_UPLOAD
                for i in items
            )
        )
        self.assertEqual(mock_s3.generate_presigned_url.call_count, 2)

    @patch("apps.leads.services.lead_card_scan_service.get_s3_client")
    @patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"})
    def test_presign_stores_notes_and_interest(self, mock_get_s3):
        mock_s3 = mock_get_s3.return_value
        mock_s3.generate_presigned_url.return_value = (
            "https://s3.example.com/put?X-Amz-Signature=abc"
        )
        assignee = User.objects.create_user(
            email="presign-assignee@test.com",
            password="secret123",
        )
        membership = WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=assignee,
            role="member",
            is_active=True,
        )

        response = self.client.post(
            self.presign_url,
            {
                "files": [
                    {
                        "filename": "hot.png",
                        "content_type": "image/png",
                        "file_size": 100,
                        "notes": "VIP — follow up tomorrow",
                        "event_interest_level": "hot",
                        "interested_in": ["product_demo", "pricing"],
                        "decision_role": "decision_maker",
                        "purchase_timeline": "0_30_days",
                        "deal_budget_range": "50k_100k",
                        "company_size": "smb",
                        "customer_type": "prospect",
                        "preferred_contact_method": "whatsapp",
                        "next_action": "call",
                        "detailed_next_action": "Send pricing",
                        "follow_up_reminder": "1_day_before",
                        "consent_given": True,
                        "assigned_to_id": str(membership.id),
                        "next_follow_up_date": "2026-08-04",
                    },
                    {
                        "filename": "legacy.jpg",
                        "content_type": "image/jpeg",
                        "file_size": 100,
                        "interest_level": "high",
                    },
                ],
                "event_id": str(self.event.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        batch_id = response.data["batch"]["id"]
        items = list(
            LeadCardScanItem.objects.filter(batch_id=batch_id).order_by(
                "created_at"
            )
        )
        self.assertEqual(items[0].notes, "VIP — follow up tomorrow")
        self.assertEqual(items[0].event_interest_level, "hot")
        self.assertEqual(items[0].capture_fields.get("interested_in"), ["product_demo", "pricing"])
        self.assertEqual(items[0].capture_fields.get("decision_role"), "decision_maker")
        self.assertTrue(items[0].capture_fields.get("decision_maker"))
        self.assertEqual(items[0].capture_fields.get("purchase_timeline"), "0_30_days")
        self.assertEqual(items[0].capture_fields.get("next_action"), "call")
        self.assertTrue(items[0].capture_fields.get("consent_given"))
        # Membership id resolved to user id
        self.assertEqual(
            items[0].capture_fields.get("assigned_to_id"), str(assignee.id)
        )
        self.assertTrue(items[0].capture_fields.get("next_follow_up_date"))
        self.assertEqual(items[1].event_interest_level, "hot")  # legacy high→hot

        detail = self.client.get(
            f"/api/v1/{self.workspace.id}/leads/bulk-ocr/{batch_id}/"
        )
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertEqual(detail.data["items"][0]["notes"], "VIP — follow up tomorrow")
        self.assertEqual(detail.data["items"][0]["event_interest_level"], "hot")
        self.assertEqual(
            detail.data["items"][0]["capture_fields"]["interested_in"],
            ["product_demo", "pricing"],
        )
        self.assertEqual(
            detail.data["items"][0]["capture_fields"]["assigned_to_id"],
            str(assignee.id),
        )

    @patch("apps.leads.services.lead_card_scan_service.get_s3_client")
    @patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"})
    def test_presign_rejects_invalid_interest(self, mock_get_s3):
        mock_s3 = mock_get_s3.return_value
        mock_s3.generate_presigned_url.return_value = "https://s3.example.com/put"
        response = self.client.post(
            self.presign_url,
            {
                "files": [
                    {
                        "filename": "bad.png",
                        "content_type": "image/png",
                        "file_size": 10,
                        "event_interest_level": "boiling",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    @patch("apps.leads.services.lead_card_scan_service.get_s3_client")
    @patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"})
    def test_presign_rejects_invalid_purchase_timeline(self, mock_get_s3):
        mock_s3 = mock_get_s3.return_value
        mock_s3.generate_presigned_url.return_value = "https://s3.example.com/put"
        response = self.client.post(
            self.presign_url,
            {
                "files": [
                    {
                        "filename": "bad.png",
                        "content_type": "image/png",
                        "file_size": 10,
                        "purchase_timeline": "yesterday",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_presign_rejects_invalid_content_type(self):
        with patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"}):
            response = self.client.post(
                self.presign_url,
                {
                    "files": [
                        {
                            "filename": "doc.pdf",
                            "content_type": "application/pdf",
                            "file_size": 100,
                        }
                    ],
                },
                format="json",
            )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    @patch("apps.leads.services.lead_card_scan_service.enqueue_batch_items")
    @patch("apps.leads.services.lead_card_scan_service._s3_object_exists")
    @patch("apps.leads.services.lead_card_scan_service.get_s3_client")
    @patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"})
    def test_start_after_presign_enqueues(
        self, mock_get_s3, mock_exists, mock_enqueue
    ):
        mock_s3 = mock_get_s3.return_value
        mock_s3.generate_presigned_url.return_value = "https://s3.example.com/put"
        mock_exists.return_value = True

        presign = self.client.post(
            self.presign_url,
            {
                "files": [
                    {
                        "filename": "card.png",
                        "content_type": "image/png",
                        "file_size": len(TINY_PNG),
                    }
                ],
                "event_id": str(self.event.id),
            },
            format="json",
        )
        self.assertEqual(presign.status_code, status.HTTP_201_CREATED)
        batch_id = presign.data["batch"]["id"]

        start = self.client.post(
            f"/api/v1/{self.workspace.id}/leads/bulk-ocr/{batch_id}/start/",
            {},
            format="json",
        )
        self.assertEqual(start.status_code, status.HTTP_202_ACCEPTED)
        item = LeadCardScanItem.objects.get(batch_id=batch_id)
        self.assertEqual(item.status, LeadCardScanItem.Status.PENDING)
        mock_enqueue.assert_called_once()

        # Second start while processing must not re-enqueue.
        start_again = self.client.post(
            f"/api/v1/{self.workspace.id}/leads/bulk-ocr/{batch_id}/start/",
            {},
            format="json",
        )
        self.assertEqual(start_again.status_code, status.HTTP_202_ACCEPTED)
        mock_enqueue.assert_called_once()

    @patch("apps.leads.services.lead_card_scan_service.enqueue_batch_items")
    @patch("apps.leads.services.lead_card_scan_service._s3_object_exists")
    @patch("apps.leads.services.lead_card_scan_service.get_s3_client")
    @patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"})
    def test_start_marks_missing_uploads_failed(
        self, mock_get_s3, mock_exists, mock_enqueue
    ):
        mock_s3 = mock_get_s3.return_value
        mock_s3.generate_presigned_url.return_value = "https://s3.example.com/put"
        mock_exists.return_value = False

        presign = self.client.post(
            self.presign_url,
            {
                "files": [
                    {
                        "filename": "missing.png",
                        "content_type": "image/png",
                        "file_size": 10,
                    }
                ],
            },
            format="json",
        )
        batch_id = presign.data["batch"]["id"]
        start = self.client.post(
            f"/api/v1/{self.workspace.id}/leads/bulk-ocr/{batch_id}/start/",
            {},
            format="json",
        )
        self.assertEqual(start.status_code, status.HTTP_202_ACCEPTED)
        item = LeadCardScanItem.objects.get(batch_id=batch_id)
        self.assertEqual(item.status, LeadCardScanItem.Status.FAILED)
        self.assertIn("Upload missing", item.error_message)
        mock_enqueue.assert_called_once()


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class LeadCreateCardImageTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="card-create@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Card Create WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    @patch("apps.leads.tasks.schedule_lead_profile_photo_enrichment")
    @patch("apps.leads.services.lead_card_scan_service.attach_card_image_to_lead")
    def test_create_lead_with_card_image(self, mock_attach, _mock_enrich):
        mock_attach.return_value = Attachment(
            id="00000000-0000-0000-0000-000000000001",
        )
        upload = SimpleUploadedFile(
            "badge.png",
            TINY_PNG,
            content_type="image/png",
        )
        response = self.client.post(
            self.url,
            {
                "email": "with-card@example.com",
                "first_name": "With",
                "last_name": "Card",
                "company": "Acme",
                "source": "ocr",
                "card_image": upload,
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        lead = Lead.objects.get(email="with-card@example.com")
        mock_attach.assert_called_once()
        self.assertEqual(mock_attach.call_args[0][0].id, lead.id)
