"""Tests for Webflow CMS sync helpers."""

from unittest.mock import MagicMock, patch

from django.test import TestCase, override_settings

from apps.platform.models.event_directory import EventDirectorySheetIntegration
from apps.platform.services.webflow_cms_sync import (
    _cms_locale_id_from_site,
    apply_webflow_integration_settings,
    map_sheet_row_to_webflow_fields,
    sync_rows_to_webflow,
    WebflowAPIError,
    WebflowCMSSync,
)


class WebflowCMSSyncTests(TestCase):
    def test_norm_lookup_key_collapses_hyphens_and_spaces(self):
        from apps.platform.services.webflow_cms_sync import _norm_lookup_key

        self.assertEqual(_norm_lookup_key("in-person"), "in person")
        self.assertEqual(_norm_lookup_key("In Person"), "in person")
        self.assertEqual(_norm_lookup_key("500--1500"), "500 1500")


    def test_cms_locale_ignores_page_locale_id_without_cms_id(self):
        site = {
            "locales": {
                "primary": {"id": "locale-page-id-only"},
                "secondary": [],
            }
        }
        self.assertEqual(_cms_locale_id_from_site(site), "")

    @patch("apps.platform.services.webflow_cms_sync._request")
    def test_list_items_retries_without_locale(self, mock_request):
        from apps.platform.services.webflow_cms_sync import (
            list_collection_items_resolved_locale,
            WebflowAPIError,
        )

        def _side_effect(method, path, **kwargs):
            params = kwargs.get("params") or {}
            if "/live" in path:
                return {"items": []}
            if params.get("cmsLocaleId"):
                raise WebflowAPIError(
                    "Validation Error: Locale not found: abc",
                    status_code=400,
                )
            return {"items": [{"id": "item-1", "fieldData": {"name": "Chicago"}}]}

        mock_request.side_effect = _side_effect
        items, used_locale = list_collection_items_resolved_locale(
            token="t",
            collection_id="loc-col",
            locale_id="bad-locale",
        )
        self.assertEqual(used_locale, "")
        self.assertEqual(items[0]["id"], "item-1")

    @patch("apps.platform.services.webflow_cms_sync._request")
    def test_list_items_merges_live_when_staged_empty(self, mock_request):
        from apps.platform.services.webflow_cms_sync import (
            list_collection_items_resolved_locale,
        )

        def _side_effect(method, path, **kwargs):
            if path.endswith("/items/live"):
                return {
                    "items": [
                        {
                            "id": "live-1",
                            "fieldData": {"name": "Chicago", "slug": "chicago"},
                        }
                    ]
                }
            return {"items": []}

        mock_request.side_effect = _side_effect
        items, _ = list_collection_items_resolved_locale(
            token="t",
            collection_id="loc-col",
            locale_id="",
        )
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["id"], "live-1")

    def test_ensure_locale_replaces_unknown_saved_id(self):
        from apps.platform.services.webflow_cms_sync import ensure_webflow_locale_id

        site = {
            "locales": {
                "primary": {"cmsLocaleId": "cms-primary"},
                "secondary": [],
            }
        }
        with patch(
            "apps.platform.services.webflow_cms_sync._request",
            return_value=site,
        ):
            resolved = ensure_webflow_locale_id(
                "t",
                "stale-page-locale",
                site_id="site-1",
            )
        self.assertEqual(resolved, "cms-primary")

    def test_apply_webflow_settings_does_not_clear_saved_collection(self):
        integration = EventDirectorySheetIntegration.objects.create(
            webflow_collection_id="col-saved",
            webflow_locale_id="loc-saved",
        )
        apply_webflow_integration_settings(
            integration,
            {"webflow_collection_id": "", "webflow_locale_id": ""},
            persist=True,
        )
        integration.refresh_from_db()
        self.assertEqual(integration.webflow_collection_id, "col-saved")
        self.assertEqual(integration.webflow_locale_id, "loc-saved")

    def test_apply_webflow_settings_updates_non_empty_values(self):
        integration = EventDirectorySheetIntegration.objects.create(
            webflow_collection_id="col-old",
        )
        apply_webflow_integration_settings(
            integration,
            {"webflow_collection_id": "col-new", "webflow_locale_id": "loc-new"},
            persist=True,
        )
        integration.refresh_from_db()
        self.assertEqual(integration.webflow_collection_id, "col-new")
        self.assertEqual(integration.webflow_locale_id, "loc-new")

    def test_resolve_events_prefers_events_over_other_collection(self):
        from apps.platform.services.webflow_cms_sync import resolve_events_collection_id

        collections = [
            {"id": "ev-1", "name": "Events"},
            {"id": "prc-1", "name": "Event prices"},
        ]
        with patch(
            "apps.platform.services.webflow_cms_sync._request",
            return_value={"displayName": "Event prices"},
        ):
            cid, label = resolve_events_collection_id(
                token="t",
                saved_collection_id="prc-1",
                collections=collections,
            )
        self.assertEqual(cid, "ev-1")
        self.assertEqual(label, "Events")

    @patch("apps.platform.services.webflow_cms_sync._request")
    @patch("apps.platform.services.webflow_cms_sync.fetch_collection_field_map")
    def test_upsert_creates_when_item_get_404(self, mock_fields, mock_request):
        mock_fields.return_value = {
            "name": {"slug": "name", "type": "PlainText"},
            "slug": {"slug": "slug", "type": "PlainText"},
        }

        def _side_effect(method, path, **kwargs):
            if method == "GET" and "/items/" in path:
                raise WebflowAPIError("missing", status_code=404)
            if method == "POST" and path.endswith("/items"):
                return {"id": "brand-new-id"}
            return {}

        mock_request.side_effect = _side_effect
        client = WebflowCMSSync(
            token="t", collection_id="col-events", locale_id=""
        )
        # Bypass __init__ field fetch already patched
        outcome = client.upsert_item(
            {
                "Events": "Test Event",
                "Slug": "test-event",
                "Item ID": "6a1965573d9fd98845ad8f8e",
            }
        )
        self.assertTrue(outcome["created"])
        self.assertEqual(outcome["id"], "brand-new-id")
        # Must not PATCH a missing item
        patch_calls = [
            c
            for c in mock_request.call_args_list
            if c.args and c.args[0] == "PATCH"
        ]
        self.assertEqual(patch_calls, [])

    @patch("apps.platform.services.webflow_cms_sync.list_collection_items")
    @patch("apps.platform.services.webflow_cms_sync._request")
    @patch("apps.platform.services.webflow_cms_sync.fetch_collection_field_map")
    def test_upsert_matches_existing_by_slug_instead_of_create(
        self, mock_fields, mock_request, mock_list
    ):
        mock_fields.return_value = {
            "name": {"slug": "name", "type": "PlainText"},
            "slug": {"slug": "slug", "type": "PlainText"},
        }
        mock_list.return_value = [
            {
                "id": "existing-cms-id",
                "fieldData": {"name": "Test Event", "slug": "test-event"},
            }
        ]
        patch_calls = []

        def _side_effect(method, path, **kwargs):
            if method == "PATCH":
                patch_calls.append(path)
                return {}
            if method == "POST":
                raise WebflowAPIError(
                    "plan limit",
                    status_code=409,
                )
            return {}

        mock_request.side_effect = _side_effect
        client = WebflowCMSSync(token="t", collection_id="col-events", locale_id="")
        outcome = client.upsert_item(
            {"Events": "Test Event", "Slug": "test-event", "Item ID": ""}
        )
        self.assertTrue(outcome["updated"])
        self.assertEqual(outcome["id"], "existing-cms-id")
        self.assertTrue(any("existing-cms-id" in p for p in patch_calls))

    @patch("apps.platform.services.webflow_cms_sync.list_collection_items")
    @patch("apps.platform.services.webflow_cms_sync._request")
    @patch("apps.platform.services.webflow_cms_sync.fetch_collection_field_map")
    def test_upsert_patches_live_when_staged_404(
        self, mock_fields, mock_request, mock_list
    ):
        mock_fields.return_value = {
            "name": {"slug": "name", "type": "PlainText"},
            "slug": {"slug": "slug", "type": "PlainText"},
            "short-description": {"slug": "short-description", "type": "PlainText"},
        }
        mock_list.return_value = [
            {
                "id": "live-only-id",
                "fieldData": {"name": "Test Event", "slug": "test-event"},
            }
        ]
        live_patches = []

        def _side_effect(method, path, **kwargs):
            if method == "PATCH" and path.endswith("/live"):
                live_patches.append(path)
                return {}
            if method == "PATCH":
                raise WebflowAPIError("missing staged", status_code=404)
            if method == "POST":
                raise WebflowAPIError("should not create", status_code=500)
            return {}

        mock_request.side_effect = _side_effect
        client = WebflowCMSSync(token="t", collection_id="col-events", locale_id="")
        outcome = client.upsert_item(
            {
                "Events": "Test Event",
                "Slug": "test-event",
                "Short Description": "Hello",
                "Item ID": "",
            }
        )
        self.assertTrue(outcome["updated"])
        self.assertEqual(outcome["id"], "live-only-id")
        self.assertTrue(outcome.get("live"))
        self.assertEqual(len(live_patches), 1)

    def test_detect_related_collections(self):
        from apps.platform.services.webflow_cms_sync import detect_related_collections

        collections = [
            {"id": "ev-1", "name": "Events"},
            {"id": "loc-1", "name": "Event Locations"},
            {"id": "ind-1", "name": "Event Industries"},
            {"id": "fmt-1", "name": "Formats"},
            {"id": "aud-1", "name": "Audiences"},
            {"id": "prc-1", "name": "Event prices"},
        ]
        events_id, related = detect_related_collections(collections)
        self.assertEqual(events_id, "ev-1")
        self.assertEqual(related["locations"], "loc-1")
        self.assertEqual(related["industries"], "ind-1")
        self.assertEqual(related["formats"], "fmt-1")
        self.assertEqual(related["audiences"], "aud-1")
        self.assertEqual(related["prices"], "prc-1")

    def test_map_resolves_reference_from_lookup(self):
        field_map = {
            "Events": {"slug": "name", "type": "PlainText"},
            "name": {"slug": "name", "type": "PlainText"},
            "Event Location": {"slug": "event-location", "type": "Reference"},
            "event-location": {"slug": "event-location", "type": "Reference"},
        }
        row = {"Events": "SaaStr", "Event Location": "San Francisco"}
        field_data = map_sheet_row_to_webflow_fields(
            row,
            field_map,
            reference_maps={
                "Event Location": {"san francisco": "loc-item-99"},
            },
        )
        self.assertEqual(field_data["event-location"], "loc-item-99")

    def test_map_skips_unknown_and_reference_fields(self):
        field_map = {
            "Events": {"slug": "name", "type": "PlainText"},
            "name": {"slug": "name", "type": "PlainText"},
            "Slug": {"slug": "slug", "type": "PlainText"},
            "slug": {"slug": "slug", "type": "PlainText"},
            "Event Format": {"slug": "event-format", "type": "Reference"},
            "event-format": {"slug": "event-format", "type": "Reference"},
        }
        row = {
            "Events": "SaaStr Annual",
            "Slug": "saastr-annual",
            "Event Format": "Conference",
            "Unknown Column": "nope",
        }
        field_data = map_sheet_row_to_webflow_fields(row, field_map)
        self.assertEqual(field_data["name"], "SaaStr Annual")
        self.assertEqual(field_data["slug"], "saastr-annual")
        self.assertNotIn("event-format", field_data)
        self.assertNotIn("unknown-column", field_data)

    def test_map_sheet_row_to_webflow_fields(self):
        field_map = {
            "Events": {"slug": "name", "type": "PlainText"},
            "name": {"slug": "name", "type": "PlainText"},
            "Slug": {"slug": "slug", "type": "PlainText"},
            "slug": {"slug": "slug", "type": "PlainText"},
            "Event Location": {"slug": "event-location", "type": "PlainText"},
            "event-location": {"slug": "event-location", "type": "PlainText"},
            "Logo": {"slug": "logo", "type": "Image"},
            "logo": {"slug": "logo", "type": "Image"},
        }
        row = {
            "Events": "SaaStr Annual",
            "Slug": "saastr-annual",
            "Event Location": "San Francisco",
            "Logo": "https://example.com/logo.png",
            "Item ID": "existing-id",
            "Archived": "false",
        }
        field_data = map_sheet_row_to_webflow_fields(row, field_map)
        self.assertEqual(field_data["name"], "SaaStr Annual")
        self.assertEqual(field_data["slug"], "saastr-annual")
        self.assertEqual(field_data["event-location"], "San Francisco")
        self.assertEqual(field_data["logo"], {"url": "https://example.com/logo.png"})

    @override_settings(
        WEBFLOW_SITE_TOKEN="test-token",
        WEBFLOW_EVENTS_COLLECTION_ID="col-123",
        WEBFLOW_DEFAULT_LOCALE_ID="loc-456",
    )
    @patch("apps.platform.services.webflow_cms_sync.WebflowCMSSync")
    def test_sync_rows_to_webflow_creates_and_writebacks(self, mock_client_cls):
        integration = EventDirectorySheetIntegration.objects.create()
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client
        mock_client.upsert_item.side_effect = [
            {
                "id": "new-item-1",
                "created": True,
                "updated": False,
                "archived": False,
                "draft": False,
                "sheet_row_index": 3,
            },
            {
                "id": "existing-2",
                "created": False,
                "updated": True,
                "archived": False,
                "draft": False,
                "sheet_row_index": 4,
            },
        ]
        mock_client.publish_items.return_value = 2

        rows = [
            {"Events": "New Event", "_sheet_row_index": 3},
            {"Events": "Existing Event", "Item ID": "existing-2", "_sheet_row_index": 4},
        ]
        result = sync_rows_to_webflow(integration, rows)

        self.assertEqual(result["created"], 1)
        self.assertEqual(result["updated"], 1)
        self.assertEqual(result["published"], 2)
        self.assertEqual(len(result["writebacks"]), 1)
        self.assertEqual(result["writebacks"][0]["item_id"], "new-item-1")
        integration.refresh_from_db()
        self.assertEqual(integration.last_webflow_sync_stats["created"], 1)
