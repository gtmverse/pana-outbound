"""Tests for app → HubSpot demo meeting logging (Google Meet + CRM sync)."""

from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.integrations.services.hubspot_service import (
    HUBSPOT_API_BASE,
    HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE,
    sync_demo_booking_to_hubspot,
    sync_hubspot_meeting_rows_to_demo_bookings,
    _associate_hubspot_meeting_to_contact,
    _build_hubspot_meeting_properties,
    _create_hubspot_meeting,
)
from apps.leads.models import DemoBooking
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class HubSpotMeetingAssociationTests(SimpleTestCase):
    def test_meeting_to_contact_association_type_is_200(self):
        # 198 is Email→Contact (0-49); Meeting→Contact must be 200 (0-47).
        self.assertEqual(HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE, 200)

    @patch("apps.integrations.services.hubspot_service.requests.post")
    def test_associate_meeting_uses_v4_batch_type_200(self, mock_post):
        mock_post.return_value = MagicMock(status_code=201, text="", json=lambda: {})

        err = _associate_hubspot_meeting_to_contact("token", "383065004738", "555")

        self.assertIsNone(err)
        mock_post.assert_called_once()
        args, kwargs = mock_post.call_args
        self.assertEqual(
            args[0],
            f"{HUBSPOT_API_BASE}/crm/v4/associations/meetings/contacts/batch/create",
        )
        inp = kwargs["json"]["inputs"][0]
        self.assertEqual(inp["from"]["id"], "383065004738")
        self.assertEqual(inp["to"]["id"], "555")
        self.assertEqual(
            inp["types"][0]["associationTypeId"],
            HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE,
        )

    @patch("apps.integrations.services.hubspot_service.requests.put")
    @patch("apps.integrations.services.hubspot_service.requests.post")
    def test_associate_meeting_falls_back_to_v3_put(self, mock_post, mock_put):
        mock_post.return_value = MagicMock(status_code=400, text="v4 failed")
        mock_put.return_value = MagicMock(status_code=200, text="")

        err = _associate_hubspot_meeting_to_contact("token", "meet-1", "contact-2")

        self.assertIsNone(err)
        mock_put.assert_called_once()
        self.assertEqual(
            mock_put.call_args[0][0],
            f"{HUBSPOT_API_BASE}/crm/v3/objects/meetings/meet-1/associations/contacts/contact-2/200",
        )

    @patch("apps.integrations.services.hubspot_service.requests.post")
    def test_create_meeting_includes_contact_association_in_body(self, mock_post):
        mock_resp = MagicMock(status_code=201)
        mock_resp.json.return_value = {"id": "meet-9"}
        mock_post.return_value = mock_resp

        meeting_id, _raw, err = _create_hubspot_meeting(
            "token",
            {"hs_meeting_title": "Demo"},
            contact_id="contact-3",
        )

        self.assertIsNone(err)
        self.assertEqual(meeting_id, "meet-9")
        body = mock_post.call_args.kwargs["json"]
        assoc = body["associations"][0]
        self.assertEqual(assoc["to"]["id"], "contact-3")
        self.assertEqual(
            assoc["types"][0]["associationTypeId"],
            HUBSPOT_MEETING_TO_CONTACT_ASSOCIATION_TYPE,
        )


class HubSpotDemoMeetingPushTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="hubspot-demo-meeting@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Demo Meeting WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.integration = MagicMock()
        self.integration.workspace = self.workspace
        self.integration.hubspot_portal_id = "12345"
        self.start = timezone.now() + timedelta(days=1)
        self.end = self.start + timedelta(hours=1)

    def _booking(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "lead_name": "Jane Doe",
            "lead_email": "jane@example.com",
            "event_name": "Product demo",
            "start_time": self.start,
            "end_time": self.end,
            "timezone": "UTC",
            "status": "scheduled",
            "source": "manual",
            "mode": "google_meet",
            "meeting_link": "https://meet.google.com/abc-defg-hij",
            "created_by": self.user,
        }
        defaults.update(kwargs)
        return DemoBooking.objects.create(**defaults)

    def test_build_properties_includes_google_meet_link(self):
        booking = self._booking()
        props = _build_hubspot_meeting_properties(booking)
        self.assertEqual(props["hs_meeting_title"], "Product demo")
        self.assertEqual(props["hs_meeting_external_url"], booking.meeting_link)
        self.assertEqual(props["hs_meeting_location"], booking.meeting_link)
        self.assertEqual(props["hs_meeting_outcome"], "SCHEDULED")

    def test_build_properties_google_meet_mode_without_link(self):
        booking = self._booking(meeting_link="")
        props = _build_hubspot_meeting_properties(booking)
        self.assertEqual(props["hs_meeting_location"], "Google Meet")

    def test_build_properties_hubspot_mode(self):
        booking = self._booking(mode="hubspot", meeting_link="")
        props = _build_hubspot_meeting_properties(booking)
        self.assertEqual(props["hs_meeting_location"], "HubSpot")
        self.assertNotIn("hubspot_owner_id", props)

    @patch(
        "apps.integrations.services.hubspot_service._get_hubspot_owner_id_by_email",
        return_value="owner-55",
    )
    def test_build_properties_sets_owner_from_created_by(self, mock_owner):
        booking = self._booking()
        props = _build_hubspot_meeting_properties(booking, access_token="token")
        self.assertEqual(props["hubspot_owner_id"], "owner-55")
        mock_owner.assert_called_once_with(
            "token", "hubspot-demo-meeting@test.com", owner_cache=None
        )

    @patch("apps.integrations.services.credential_resolver.resolve_hubspot_auth")
    @patch(
        "apps.integrations.services.hubspot_service.get_valid_access_token",
        return_value=("token", None),
    )
    @patch(
        "apps.integrations.services.hubspot_service._resolve_hubspot_contact_id_for_booking",
        return_value=("hs-contact-9", None),
    )
    @patch(
        "apps.integrations.services.hubspot_service._associate_hubspot_meeting_to_contact",
        return_value=None,
    )
    @patch(
        "apps.integrations.services.hubspot_service._create_hubspot_meeting",
        return_value=("hs-meet-42", {"id": "hs-meet-42"}, None),
    )
    def test_sync_creates_meeting_and_stores_id(
        self,
        mock_create,
        mock_associate,
        _mock_contact,
        _mock_token,
        mock_resolve,
    ):
        mock_resolve.return_value = self.integration
        booking = self._booking()

        meeting_id, err = sync_demo_booking_to_hubspot(self.workspace, booking)

        self.assertIsNone(err)
        self.assertEqual(meeting_id, "hs-meet-42")
        booking.refresh_from_db()
        self.assertEqual(booking.hubspot_meeting_id, "hs-meet-42")
        mock_create.assert_called_once()
        call_args, call_kwargs = mock_create.call_args
        self.assertEqual(call_args[0], "token")
        self.assertEqual(call_kwargs.get("contact_id"), "hs-contact-9")
        mock_associate.assert_called_once_with("token", "hs-meet-42", "hs-contact-9")

    @patch("apps.integrations.services.credential_resolver.resolve_hubspot_auth")
    @patch(
        "apps.integrations.services.hubspot_service.get_valid_access_token",
        return_value=("token", None),
    )
    @patch("apps.integrations.services.hubspot_service._create_hubspot_meeting")
    def test_sync_skips_hubspot_sourced_booking(
        self,
        mock_create,
        _mock_token,
        mock_resolve,
    ):
        mock_resolve.return_value = self.integration
        booking = self._booking(source="hubspot", hubspot_meeting_id="hs-existing")

        meeting_id, err = sync_demo_booking_to_hubspot(self.workspace, booking)

        self.assertIsNone(meeting_id)
        self.assertIsNone(err)
        mock_create.assert_not_called()

    @patch("apps.integrations.services.credential_resolver.resolve_hubspot_auth")
    @patch(
        "apps.integrations.services.hubspot_service.get_valid_access_token",
        return_value=("token", None),
    )
    @patch(
        "apps.integrations.services.hubspot_service._resolve_hubspot_contact_id_for_booking",
        return_value=("hs-contact-9", None),
    )
    @patch(
        "apps.integrations.services.hubspot_service._associate_hubspot_meeting_to_contact",
        return_value=None,
    )
    @patch(
        "apps.integrations.services.hubspot_service._patch_hubspot_meeting",
        return_value=({"id": "hs-meet-42"}, None),
    )
    @patch("apps.integrations.services.hubspot_service._create_hubspot_meeting")
    def test_sync_updates_existing_meeting(
        self,
        mock_create,
        mock_patch,
        mock_associate,
        _mock_contact,
        _mock_token,
        mock_resolve,
    ):
        mock_resolve.return_value = self.integration
        booking = self._booking(hubspot_meeting_id="hs-meet-42")

        meeting_id, err = sync_demo_booking_to_hubspot(self.workspace, booking)

        self.assertIsNone(err)
        self.assertEqual(meeting_id, "hs-meet-42")
        mock_patch.assert_called_once()
        mock_create.assert_not_called()
        mock_associate.assert_called_once_with("token", "hs-meet-42", "hs-contact-9")


class HubSpotInboundMeetingPreserveTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="hubspot-inbound-preserve@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Preserve WS")
        self.integration = MagicMock()
        self.integration.workspace = self.workspace
        self.integration.hubspot_portal_id = "999"
        self.integration.user = self.user
        self.start = timezone.now() + timedelta(days=2)
        self.end = self.start + timedelta(hours=1)

    @patch(
        "apps.integrations.services.hubspot_service.batch_read_meeting_contact_ids",
        return_value=({"hs-meet-1": []}, None),
    )
    @patch(
        "apps.integrations.services.hubspot_service.batch_read_contacts_for_meetings",
        return_value={},
    )
    def test_inbound_sync_does_not_overwrite_outbound_source(self, _mock_contacts, _mock_assoc):
        booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Jane Doe",
            lead_email="jane@example.com",
            event_name="Product demo",
            start_time=self.start,
            end_time=self.end,
            timezone="UTC",
            status="scheduled",
            source="manual",
            mode="google_meet",
            meeting_link="https://meet.google.com/abc-defg-hij",
            hubspot_meeting_id="hs-meet-1",
            created_by=self.user,
        )
        row = {
            "id": "hs-meet-1",
            "properties": {
                "hs_meeting_title": "HubSpot title",
                "hs_meeting_start_time": str(int(self.start.timestamp() * 1000)),
                "hs_meeting_end_time": str(int(self.end.timestamp() * 1000)),
                "hs_meeting_outcome": "SCHEDULED",
            },
        }

        result = sync_hubspot_meeting_rows_to_demo_bookings(
            self.integration,
            self.user,
            "token",
            [row],
        )

        booking.refresh_from_db()
        self.assertEqual(result["updated"], 1)
        self.assertEqual(result["created"], 0)
        self.assertEqual(booking.source, "manual")
        self.assertEqual(booking.mode, "google_meet")
        self.assertEqual(booking.meeting_link, "https://meet.google.com/abc-defg-hij")

    def test_parse_hubspot_meeting_title_handling(self):
        from apps.integrations.services.hubspot_service import _parse_hubspot_meeting_title

        # Sample meeting string with contact name
        lead, event = _parse_hubspot_meeting_title("(Sample meeting) Maria Johnson (Sample Contact)")
        self.assertEqual(lead, "Maria Johnson")
        self.assertEqual(event, "Demo Session")

        # Generic title without contact
        lead, event = _parse_hubspot_meeting_title("Demo Session")
        self.assertEqual(lead, "Unknown Lead")
        self.assertEqual(event, "Demo Session")

        # Generic title with contact name provided
        lead, event = _parse_hubspot_meeting_title("Demo Session", contact_name="Jane Smith")
        self.assertEqual(lead, "Jane Smith")
        self.assertEqual(event, "Demo Session")
