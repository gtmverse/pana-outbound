"""HubSpot Meetings scheduling pages (meeting-links), not CRM meeting objects."""

from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase

from apps.integrations.services import hubspot_service


class NormalizeHubSpotMeetingLinkTests(SimpleTestCase):
    def test_maps_personal_link_and_default(self):
        row = {
            "id": "3779484",
            "slug": "pana",
            "link": "https://meetings.hubspot.com/pana",
            "name": "60 min, 30 min, and 15 min meeting",
            "type": "PERSONAL_LINK",
            "organizerUserId": "2195101",
            "userIdsOfLinkMembers": ["2195101"],
            "defaultLink": True,
        }
        parsed = hubspot_service.normalize_hubspot_meeting_link(row, "Pana Outbound")
        self.assertEqual(parsed["id"], "3779484")
        self.assertEqual(parsed["type_label"], "One-on-one")
        self.assertEqual(parsed["organizer_name"], "Pana Outbound")
        self.assertTrue(parsed["default_link"])
        self.assertEqual(parsed["slug"], "pana")

    def test_maps_group_and_round_robin_labels(self):
        group = hubspot_service.normalize_hubspot_meeting_link(
            {"id": "1", "type": "GROUP_CALENDAR", "name": "Team"}
        )
        robin = hubspot_service.normalize_hubspot_meeting_link(
            {"id": "2", "type": "ROUND_ROBIN_CALENDAR", "name": "Queue"}
        )
        self.assertEqual(group["type_label"], "Group")
        self.assertEqual(robin["type_label"], "Round robin")

    def test_skips_rows_without_id(self):
        self.assertIsNone(hubspot_service.normalize_hubspot_meeting_link({"name": "x"}))

    def test_reads_nested_meeting_link_id(self):
        parsed = hubspot_service.normalize_hubspot_meeting_link(
            {"meetingLink": {"id": "99", "name": "Nested", "slug": "nested"}}
        )
        self.assertEqual(parsed["id"], "99")
        self.assertEqual(parsed["name"], "Nested")
        self.assertEqual(parsed["slug"], "nested")


class NormalizeHubSpotAvailabilityTests(SimpleTestCase):
    def test_flattens_duration_groups_and_filters_day(self):
        payload = {
            "isOffline": False,
            "linkAvailability": {
                "hasMore": False,
                "linkAvailabilityByDuration": {
                    "1800000": {
                        "meetingDurationMillis": 1800000,
                        "availabilities": [
                            {
                                "startMillisUtc": 1760360400000,
                                "endMillisUtc": 1760362200000,
                            },
                            {
                                "startMillisUtc": 1760446800000,
                                "endMillisUtc": 1760448600000,
                            },
                        ],
                    }
                },
            },
        }
        from datetime import date

        first = hubspot_service.normalize_hubspot_availability(
            payload, start_date=date(2025, 10, 13), timezone_name="UTC"
        )
        self.assertEqual(first["durations"][0]["minutes"], 30)
        self.assertEqual(len(first["slots"]), 1)
        self.assertEqual(first["slots"][0]["start_time"], "2025-10-13T13:00:00Z")

        empty = hubspot_service.normalize_hubspot_availability(
            payload, start_date=date(2025, 10, 12), timezone_name="UTC"
        )
        self.assertEqual(empty["slots"], [])


class FetchHubSpotMeetingLinksTests(SimpleTestCase):
    @patch("apps.integrations.services.hubspot_service.fetch_hubspot_owner_names_by_user_id")
    @patch("apps.integrations.services.hubspot_service.requests.get")
    def test_paginates_and_attaches_organizer_names(self, mock_get, mock_owners):
        page1 = MagicMock()
        page1.status_code = 200
        page1.json.return_value = {
            "results": [
                {
                    "id": "2",
                    "name": "Beta",
                    "type": "GROUP_CALENDAR",
                    "organizerUserId": "9",
                    "defaultLink": False,
                    "slug": "beta",
                    "link": "https://meetings.hubspot.com/beta",
                    "userIdsOfLinkMembers": [],
                }
            ],
            "paging": {"next": {"after": "cursor-2"}},
        }
        page2 = MagicMock()
        page2.status_code = 200
        page2.json.return_value = {
            "results": [
                {
                    "id": "1",
                    "name": "Alpha",
                    "type": "PERSONAL_LINK",
                    "organizerUserId": "8",
                    "defaultLink": True,
                    "slug": "alpha",
                    "link": "https://meetings.hubspot.com/alpha",
                    "userIdsOfLinkMembers": ["8"],
                }
            ]
        }
        mock_get.side_effect = [page1, page2]
        mock_owners.return_value = {"8": "Ada Owner", "9": "Team Lead"}

        links, err = hubspot_service.fetch_all_hubspot_meeting_links("token")
        self.assertIsNone(err)
        self.assertEqual([item["id"] for item in links], ["1", "2"])
        self.assertEqual(links[0]["organizer_name"], "Ada Owner")
        self.assertTrue(links[0]["default_link"])
        self.assertEqual(mock_get.call_count, 2)
        self.assertIn("/scheduler/2026-03/meetings/meeting-links", mock_get.call_args_list[0][0][0])

    @patch("apps.integrations.services.hubspot_service.fetch_hubspot_owner_names_by_user_id")
    @patch("apps.integrations.services.hubspot_service.requests.get")
    def test_retries_by_organizer_when_unfiltered_list_is_empty(self, mock_get, mock_owners):
        empty = MagicMock()
        empty.status_code = 200
        empty.json.return_value = {"results": [], "total": 0}
        token_info = MagicMock()
        token_info.status_code = 200
        token_info.json.return_value = {
            "user_id": "8",
            "scopes": ["oauth", "scheduler.meetings.meeting-link.read"],
        }
        page = MagicMock()
        page.status_code = 200
        page.json.return_value = {
            "results": [
                {
                    "id": "1",
                    "name": "Alpha",
                    "type": "PERSONAL_LINK",
                    "organizerUserId": "8",
                    "defaultLink": True,
                    "slug": "alpha",
                    "link": "https://meetings.hubspot.com/alpha",
                    "userIdsOfLinkMembers": ["8"],
                }
            ]
        }
        mock_get.side_effect = [empty, token_info, page]
        mock_owners.return_value = {"8": "Ada Owner"}

        links, err = hubspot_service.fetch_all_hubspot_meeting_links("token")
        self.assertIsNone(err)
        self.assertEqual(len(links), 1)
        self.assertEqual(links[0]["name"], "Alpha")
        organizer_call = mock_get.call_args_list[2]
        self.assertEqual(organizer_call[1]["params"]["organizerUserId"], "8")

    @patch("apps.integrations.services.hubspot_service.fetch_hubspot_owner_names_by_user_id")
    @patch("apps.integrations.services.hubspot_service.requests.get")
    def test_falls_back_to_v3_when_versioned_path_is_gone(self, mock_get, mock_owners):
        missing = MagicMock()
        missing.status_code = 404
        missing.json.return_value = {}
        missing.text = "not found"
        page = MagicMock()
        page.status_code = 200
        page.json.return_value = {
            "results": [
                {
                    "id": "7",
                    "name": "Legacy",
                    "type": "PERSONAL_LINK",
                    "organizerUserId": "8",
                    "slug": "legacy",
                    "link": "https://meetings.hubspot.com/legacy",
                    "userIdsOfLinkMembers": ["8"],
                }
            ]
        }
        mock_get.side_effect = [missing, page]
        mock_owners.return_value = {"8": "Ada Owner"}

        links, err = hubspot_service.fetch_all_hubspot_meeting_links("token")
        self.assertIsNone(err)
        self.assertEqual(links[0]["id"], "7")
        self.assertIn("/scheduler/v3/meetings/meeting-links", mock_get.call_args_list[1][0][0])

    @patch("apps.integrations.services.hubspot_service.requests.get")
    def test_empty_list_with_missing_token_scope_returns_reconnect_message(self, mock_get):
        empty = MagicMock()
        empty.status_code = 200
        empty.json.return_value = {"results": [], "total": 0}
        token_info = MagicMock()
        token_info.status_code = 200
        token_info.json.return_value = {
            "user_id": "8",
            "scopes": ["oauth", "crm.objects.contacts.read"],
        }
        mock_get.side_effect = [empty, token_info]

        links, err = hubspot_service.fetch_all_hubspot_meeting_links("token")
        self.assertIsNone(links)
        self.assertIn("scheduler.meetings.meeting-link.read", err)

    @patch("apps.integrations.services.hubspot_service.requests.get")
    def test_missing_scope_returns_reconnect_message(self, mock_get):
        resp = MagicMock()
        resp.status_code = 403
        resp.json.return_value = {"category": "MISSING_SCOPES"}
        resp.text = "missing scopes"
        mock_get.return_value = resp

        links, err = hubspot_service.fetch_all_hubspot_meeting_links("token")
        self.assertIsNone(links)
        self.assertIn("scheduler.meetings.meeting-link.read", err)
        self.assertIn("Reconnect HubSpot", err)

    @patch("apps.integrations.services.hubspot_service.fetch_hubspot_owner_names_by_user_id")
    @patch("apps.integrations.services.hubspot_service.requests.get")
    def test_versioned_path_403_falls_back_to_v3(self, mock_get, mock_owners):
        blocked = MagicMock()
        blocked.status_code = 403
        blocked.json.return_value = {"message": "This API version is not enabled"}
        blocked.text = "This API version is not enabled"
        page = MagicMock()
        page.status_code = 200
        page.json.return_value = {
            "results": [
                {
                    "id": "7",
                    "name": "Legacy",
                    "type": "PERSONAL_LINK",
                    "organizerUserId": "8",
                    "slug": "legacy",
                    "link": "https://meetings.hubspot.com/legacy",
                    "userIdsOfLinkMembers": ["8"],
                }
            ]
        }
        mock_get.side_effect = [blocked, page]
        mock_owners.return_value = {"8": "Ada Owner"}

        links, err = hubspot_service.fetch_all_hubspot_meeting_links("token")
        self.assertIsNone(err)
        self.assertEqual(links[0]["id"], "7")
        self.assertIn("/scheduler/v3/meetings/meeting-links", mock_get.call_args_list[1][0][0])


class FetchHubSpotAvailabilityTests(SimpleTestCase):
    @patch("apps.integrations.services.hubspot_service.requests.get")
    def test_requests_book_endpoint_with_timezone_and_offset(self, mock_get):
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {"linkAvailability": {"linkAvailabilityByDuration": {}}}
        mock_get.return_value = resp

        payload, err = hubspot_service.fetch_hubspot_meeting_availability(
            "token", "pana", "America/New_York", month_offset=1
        )
        self.assertIsNone(err)
        self.assertEqual(payload["linkAvailability"]["linkAvailabilityByDuration"], {})
        args, kwargs = mock_get.call_args
        self.assertIn("/scheduler/2026-03/meetings/meeting-links/book/pana", args[0])
        self.assertEqual(kwargs["params"]["timezone"], "America/New_York")
        self.assertEqual(kwargs["params"]["monthOffset"], 1)
