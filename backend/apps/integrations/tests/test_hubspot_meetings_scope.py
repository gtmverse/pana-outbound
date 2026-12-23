"""HubSpot OAuth scopes include CRM meetings read access."""

from django.test import SimpleTestCase, override_settings

from apps.integrations.services import hubspot_service
from apps.integrations.providers.registry import get_registry


# generate_auth_url returns None without a client ID (CI has none configured).
@override_settings(HUBSPOT_CLIENT_ID='client-id')
class HubSpotMeetingsScopeTests(SimpleTestCase):
    def test_meetings_scope_documented_for_future_oauth(self):
        self.assertEqual(hubspot_service.HUBSPOT_MEETINGS_SCOPE, "crm.objects.meetings.read")
        self.assertEqual(hubspot_service.HUBSPOT_MEETINGS_WRITE_SCOPE, "crm.objects.meetings.write")

    def test_auth_url_matches_hubspot_app_required_scopes_only(self):
        url = hubspot_service.generate_auth_url(
            "https://example.com/callback",
            "state-token",
        )
        self.assertIn("scope=oauth+crm.objects.contacts.read", url)
        self.assertNotIn("crm.objects.meetings", url)
        self.assertIn("optional_scope=", url)
        self.assertIn("scheduler.meetings.meeting-link.read", url)

    def test_meeting_links_and_owners_scopes_are_optional_oauth(self):
        self.assertEqual(
            hubspot_service.HUBSPOT_MEETING_LINKS_SCOPE,
            "scheduler.meetings.meeting-link.read",
        )
        self.assertEqual(
            hubspot_service.HUBSPOT_OWNERS_SCOPE,
            "crm.objects.owners.read",
        )
        self.assertEqual(
            hubspot_service.HUBSPOT_OPTIONAL_SCOPES,
            (
                f"{hubspot_service.HUBSPOT_MEETING_LINKS_SCOPE} "
                f"{hubspot_service.HUBSPOT_OWNERS_SCOPE} "
                "crm.schemas.contacts.read "
                "crm.schemas.contacts.write "
                "crm.objects.companies.read"
            ),
        )
        # Custom property provisioning and company sync must never block connect.
        self.assertNotIn("crm.schemas", hubspot_service.HUBSPOT_REQUIRED_SCOPES)
        self.assertNotIn("companies", hubspot_service.HUBSPOT_REQUIRED_SCOPES)
        url = hubspot_service.generate_auth_url(
            "https://example.com/callback",
            "state-token",
        )
        self.assertIn("scheduler.meetings.meeting-link.read", url)
        self.assertIn("crm.objects.owners.read", url)

    def test_manifest_scopes_match_hubspot_app_required_scopes(self):
        manifest = get_registry().require("hubspot")
        scopes = (manifest.oauth or {}).get("scopes") or []
        for required in (
            "crm.objects.contacts.read",
            "crm.objects.contacts.write",
            "crm.objects.deals.read",
        ):
            self.assertIn(required, scopes)
        self.assertNotIn("crm.objects.meetings.read", scopes)
