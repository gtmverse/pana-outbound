"""Tests for Apollo profile photo enrichment on scan-captured leads."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.enrichment import (
    apply_profile_photo_to_lead,
    map_apollo_person_to_enriched_data,
)
from apps.leads.services.lead_photo_fields import resolve_incoming_photo_url
from apps.leads.tasks import (
    lead_has_profile_photo_match_keys,
    schedule_lead_profile_photo_enrichment,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

APOLLO_PERSON_WITH_PHOTO = {
    "first_name": "Jane",
    "last_name": "Doe",
    "name": "Jane Doe",
    "title": "VP Sales",
    "email": "jane@acme.com",
    "photo_url": "https://cdn.example.com/jane.jpg",
    "organization": {"name": "Acme Inc"},
}


class ApolloPhotoMappingTests(TestCase):
    def test_map_apollo_person_includes_photo_url(self):
        data = map_apollo_person_to_enriched_data(APOLLO_PERSON_WITH_PHOTO)
        self.assertEqual(data["photo_url"], "https://cdn.example.com/jane.jpg")


class ResolveIncomingPhotoUrlTests(TestCase):
    def test_photo_url_wins_over_profile_image_url(self):
        attrs = {"profile_image_url": "https://example.com/a.jpg"}
        url = resolve_incoming_photo_url(
            {"photo_url": "https://cdn.example.com/jane.jpg"},
            attrs,
        )
        self.assertEqual(url, "https://cdn.example.com/jane.jpg")
        self.assertNotIn("profile_image_url", attrs)
        self.assertNotIn("photo_url", attrs)

    def test_falls_back_to_profile_image_url(self):
        attrs = {"profile_image_url": "https://example.com/a.jpg"}
        url = resolve_incoming_photo_url({}, attrs)
        self.assertEqual(url, "https://example.com/a.jpg")
        self.assertNotIn("profile_image_url", attrs)


class LeadProfilePhotoHelpersTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="photo-lead@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Photo WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.person = Person.objects.create(
            primary_email="scan@example.com",
            full_name="Scan Lead",
        )

    def _lead(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "person": self.person,
            "first_name": "Scan",
            "last_name": "Lead",
            "email": "scan@example.com",
            "company": "Acme",
            "source": "ocr",
        }
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def test_match_keys_require_email_or_name_and_company(self):
        lead = self._lead(email="a@b.com", company="")
        self.assertTrue(lead_has_profile_photo_match_keys(lead))
        lead = self._lead(email="", company="Acme", first_name="Jane")
        self.assertTrue(lead_has_profile_photo_match_keys(lead))
        lead = self._lead(email="", company="", first_name="Jane")
        self.assertFalse(lead_has_profile_photo_match_keys(lead))

    @patch("apps.leads.services.lead_profile_image_service.mirror_profile_image_to_s3")
    def test_apply_profile_photo_mirrors_to_s3(self, mock_mirror):
        mock_mirror.return_value = "https://bucket.s3.us-east-1.amazonaws.com/photo.jpg"
        lead = self._lead()
        applied = apply_profile_photo_to_lead(lead, "https://cdn.example.com/jane.jpg")
        self.assertTrue(applied)
        lead.refresh_from_db()
        self.assertEqual(
            lead.profile_image_url,
            "https://bucket.s3.us-east-1.amazonaws.com/photo.jpg",
        )

    @patch("apps.leads.services.lead_profile_image_service.mirror_profile_image_to_s3")
    def test_replaces_linkedin_cdn_url_when_mirror_succeeds(self, mock_mirror):
        mock_mirror.return_value = "https://bucket.s3.us-east-1.amazonaws.com/photo.jpg"
        lead = self._lead(
            profile_image_url="https://media.licdn.com/dms/image/v2/abc/photo.jpg"
        )
        applied = apply_profile_photo_to_lead(
            lead,
            "https://media.licdn.com/dms/image/v2/abc/photo.jpg",
        )
        self.assertTrue(applied)
        lead.refresh_from_db()
        self.assertEqual(
            lead.profile_image_url,
            "https://bucket.s3.us-east-1.amazonaws.com/photo.jpg",
        )

    @patch("apps.leads.tasks.enrich_lead_profile_photo.delay")
    def test_schedule_only_for_scan_sources(self, mock_delay):
        manual = self._lead(source="manual")
        with self.captureOnCommitCallbacks(execute=True):
            schedule_lead_profile_photo_enrichment(manual)
        mock_delay.assert_not_called()

        ocr = self._lead(source="ocr")
        with self.captureOnCommitCallbacks(execute=True):
            schedule_lead_profile_photo_enrichment(ocr)
        mock_delay.assert_called_once_with(str(ocr.id))

    @patch("apps.leads.tasks.enrich_lead_profile_photo.delay")
    def test_schedule_skips_when_photo_already_set(self, mock_delay):
        lead = self._lead(
            source="ocr",
            profile_image_url="https://bucket.s3.us-east-1.amazonaws.com/existing.jpg",
        )
        schedule_lead_profile_photo_enrichment(lead)
        mock_delay.assert_not_called()


class LeadOcrResponseUnchangedTests(TestCase):
    """Mobile OCR contract: extracted, confidence, method (+ optional event fields)."""

    def setUp(self):
        self.user = User.objects.create_user(
            email="ocr-api@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="OCR WS")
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
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch("apps.leads.views.LeadOcrService")
    def test_ocr_response_shape_unchanged(self, mock_service_cls):
        mock_service = mock_service_cls.return_value
        mock_service.extract_from_bytes.return_value = (
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "display_name": "Jane Doe",
                "company": "Acme",
                "job_title": "",
                "email": "jane@acme.com",
                "phone": "",
                "website": "",
                "employee_id": "",
                "card_type": "business_card",
            },
            0.92,
            "vision",
        )

        url = (
            f"/api/v1/{self.workspace.id}/leads/events/"
            f"{self.event.id}/leads/ocr/"
        )
        response = self.client.post(
            url,
            {
                "image": SimpleUploadedFile(
                    "card.jpg",
                    b"fake-image-bytes",
                    content_type="image/jpeg",
                ),
            },
            format="multipart",
        )
        self.assertEqual(
            response.status_code,
            status.HTTP_200_OK,
            getattr(response, "data", response.content),
        )
        self.assertEqual(set(response.data.keys()), {
            "extracted",
            "confidence",
            "method",
            "event_id",
            "event_name",
        })
        self.assertNotIn("photo_url", response.data)
        self.assertNotIn("profile_image_url", response.data)
        self.assertNotIn("avatar_url", response.data)


class LeadSerializerAvatarTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Avatar WS")
        person = Person.objects.create(
            primary_email="avatar@example.com",
            full_name="Avatar Lead",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            first_name="Avatar",
            last_name="Lead",
            email="avatar@example.com",
            source="manual",
            profile_image_url="https://bucket.s3.us-east-1.amazonaws.com/a.jpg",
        )

    def test_avatar_url_exposed_on_lead_serializer(self):
        from apps.leads.serializers.lead_serializer import LeadSerializer

        data = LeadSerializer(self.lead).data
        self.assertEqual(data["avatar_url"], "https://bucket.s3.us-east-1.amazonaws.com/a.jpg")
        self.assertEqual(data["profile_image_url"], "https://bucket.s3.us-east-1.amazonaws.com/a.jpg")


class LeadCreatePhotoUrlTests(TestCase):
    """Mobile flow: enrich returns photo_url; create accepts the same key."""

    def setUp(self):
        self.user = User.objects.create_user(
            email="create-photo@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Create Photo WS")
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
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

    @patch("apps.leads.services.lead_profile_image_service.mirror_profile_image_to_s3")
    @patch("apps.leads.tasks.enrich_lead_profile_photo.delay")
    def test_create_accepts_photo_url_from_enrich(self, mock_delay, mock_mirror):
        mock_mirror.return_value = "https://bucket.s3.us-east-1.amazonaws.com/new.jpg"
        response = self.client.post(
            self.url,
            {
                "email": "jane@acme.com",
                "first_name": "Jane",
                "last_name": "Doe",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "ocr",
                "photo_url": "https://cdn.example.com/jane.jpg",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["avatar_url"], "https://bucket.s3.us-east-1.amazonaws.com/new.jpg")
        self.assertNotIn("photo_url", response.data)

        lead = Lead.objects.get(email="jane@acme.com")
        self.assertEqual(
            lead.profile_image_url,
            "https://bucket.s3.us-east-1.amazonaws.com/new.jpg",
        )
        mock_delay.assert_not_called()

    @patch("apps.leads.services.lead_profile_image_service.mirror_profile_image_to_s3")
    def test_recapture_applies_photo_url(self, mock_mirror):
        mock_mirror.return_value = "https://bucket.s3.us-east-1.amazonaws.com/recap.jpg"
        person = Person.objects.create(
            primary_email="recap@example.com",
            full_name="Recap Lead",
        )
        existing = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=self.event,
            email="recap@example.com",
            first_name="Recap",
            last_name="Lead",
            company="Acme",
            source="ocr",
            captured_by=self.user,
        )
        response = self.client.post(
            self.url,
            {
                "email": "recap@example.com",
                "first_name": "Recap",
                "last_name": "Lead",
                "company": "Acme",
                "event": str(self.event.id),
                "source": "ocr",
                "photo_url": "https://cdn.example.com/recap.jpg",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data.get("recaptured"))
        self.assertEqual(
            response.data["avatar_url"],
            "https://bucket.s3.us-east-1.amazonaws.com/recap.jpg",
        )
        existing.refresh_from_db()
        self.assertEqual(
            existing.profile_image_url,
            "https://bucket.s3.us-east-1.amazonaws.com/recap.jpg",
        )

    @patch("apps.leads.services.lead_profile_image_service.mirror_profile_image_to_s3")
    def test_patch_accepts_photo_url(self, mock_mirror):
        mock_mirror.return_value = "https://bucket.s3.us-east-1.amazonaws.com/patch.jpg"
        person = Person.objects.create(
            primary_email="patch@example.com",
            full_name="Patch Lead",
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email="patch@example.com",
            first_name="Patch",
            last_name="Lead",
            source="manual",
        )
        detail_url = f"/api/v1/{self.workspace.id}/leads/{lead.id}/"
        response = self.client.patch(
            detail_url,
            {"photo_url": "https://cdn.example.com/patch.jpg"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["avatar_url"], "https://bucket.s3.us-east-1.amazonaws.com/patch.jpg")


class MirrorProfileImageHeaderTests(SimpleTestCase):
    @patch.dict("os.environ", {"AWS_S3_BUCKET_NAME": "test-bucket"})
    @patch("apps.leads.services.lead_profile_image_service._s3_client")
    @patch("apps.leads.services.lead_profile_image_service.requests.get")
    def test_download_uses_browser_headers(self, mock_get, mock_s3):
        from apps.leads.services.lead_profile_image_service import (
            _DOWNLOAD_HEADERS,
            mirror_profile_image_to_s3,
        )

        jpeg = b"\xff\xd8\xff\xe0" + b"\x00" * 12
        mock_get.return_value.status_code = 200
        mock_get.return_value.content = jpeg
        mock_get.return_value.headers = {"Content-Type": "image/jpeg"}
        mock_get.return_value.raise_for_status = lambda: None
        mock_s3.return_value.put_object.return_value = {}

        url = "https://media.licdn.com/dms/image/v2/abc/photo.jpg"
        result = mirror_profile_image_to_s3(
            workspace_id="ws-1",
            lead_id="lead-1",
            source_url=url,
        )
        self.assertIsNotNone(result)
        mock_get.assert_called_once()
        self.assertEqual(mock_get.call_args.kwargs["headers"], _DOWNLOAD_HEADERS)


class HotlinkProfileUrlTests(SimpleTestCase):
    def test_linkedin_cdn_is_blocked(self):
        from apps.leads.services.lead_profile_image_service import (
            is_durable_profile_image_url,
            is_hotlink_blocked_profile_url,
        )

        licdn = "https://media.licdn.com/dms/image/v2/abc/photo.jpg"
        self.assertTrue(is_hotlink_blocked_profile_url(licdn))
        self.assertFalse(is_durable_profile_image_url(licdn))
        self.assertTrue(
            is_durable_profile_image_url(
                "https://bucket.s3.us-east-1.amazonaws.com/photo.jpg"
            )
        )
