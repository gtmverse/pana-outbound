"""Tests for AI discovery provider selection."""

from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase, override_settings
from rest_framework import status
from rest_framework.test import APIRequestFactory

from apps.events.api.discovery_views import DiscoveredEventSearchView
from apps.events.services.event_discovery import (
    _openai_response_text,
    _raise_provider_http_error,
    call_openai_discovery,
    fetch_discovery_candidates,
)


class EventDiscoveryProviderTests(SimpleTestCase):
    def setUp(self):
        self.workspace = MagicMock()
        self.workspace.name = "Test WS"
        self.workspace.currency = "USD"
        self.icp = None
        self.sample_items = [{"event_name": "Summit 2026", "start_date": "2026-09-01"}]

    @override_settings(
        PERPLEXITY_API_KEY="pplx-test",
        OPENAI_API_KEY="sk-test",
        DISCOVERY_PREFER_PERPLEXITY=False,
    )
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_prefers_openai_search_by_default(
        self, mock_prompt, mock_pplx, mock_openai
    ):
        mock_prompt.return_value = ("system", "user")
        mock_openai.return_value = self.sample_items

        items, provider = fetch_discovery_candidates(self.workspace, self.icp)

        self.assertEqual(items, self.sample_items)
        self.assertEqual(provider, "openai")
        mock_openai.assert_called_once()
        mock_pplx.assert_not_called()
        self.assertTrue(mock_prompt.call_args.kwargs["deep_search"])

    @override_settings(
        PERPLEXITY_API_KEY="pplx-test",
        OPENAI_API_KEY="sk-test",
        DISCOVERY_PREFER_PERPLEXITY=True,
    )
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_prefers_perplexity_when_configured(
        self, mock_prompt, mock_pplx, mock_openai
    ):
        mock_prompt.return_value = ("system", "user")
        mock_pplx.return_value = self.sample_items

        items, provider = fetch_discovery_candidates(self.workspace, self.icp)

        self.assertEqual(items, self.sample_items)
        self.assertEqual(provider, "perplexity")
        mock_pplx.assert_called_once()
        mock_openai.assert_not_called()
        mock_prompt.assert_called_once()
        self.assertTrue(mock_prompt.call_args.kwargs["deep_search"])

    @override_settings(
        PERPLEXITY_API_KEY="pplx-test",
        OPENAI_API_KEY="sk-test",
        DISCOVERY_PREFER_PERPLEXITY=True,
    )
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_falls_back_to_openai_when_perplexity_fails(
        self, mock_prompt, mock_pplx, mock_openai
    ):
        mock_prompt.return_value = ("system", "user")
        mock_pplx.side_effect = RuntimeError("pplx down")
        mock_openai.return_value = self.sample_items

        items, provider = fetch_discovery_candidates(self.workspace, self.icp)

        self.assertEqual(items, self.sample_items)
        self.assertEqual(provider, "openai")
        mock_pplx.assert_called_once()
        mock_openai.assert_called_once()
        mock_prompt.assert_called_once()
        self.assertTrue(mock_prompt.call_args.kwargs["deep_search"])

    @override_settings(
        PERPLEXITY_API_KEY="",
        OPENAI_API_KEY="sk-test",
        DISCOVERY_PREFER_PERPLEXITY=True,
    )
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_uses_openai_when_no_perplexity_key(
        self, mock_prompt, mock_pplx, mock_openai
    ):
        mock_prompt.return_value = ("system", "user")
        mock_openai.return_value = self.sample_items

        items, provider = fetch_discovery_candidates(self.workspace, self.icp)

        self.assertEqual(provider, "openai")
        mock_pplx.assert_not_called()
        mock_openai.assert_called_once()
        self.assertTrue(mock_prompt.call_args.kwargs["deep_search"])

    @override_settings(
        PERPLEXITY_API_KEY="pplx-test",
        OPENAI_API_KEY="sk-test",
        DISCOVERY_PREFER_PERPLEXITY=False,
    )
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_openai_first_when_prefer_disabled(
        self, mock_prompt, mock_pplx, mock_openai
    ):
        mock_prompt.return_value = ("system", "user")
        mock_openai.return_value = self.sample_items

        items, provider = fetch_discovery_candidates(self.workspace, self.icp)

        self.assertEqual(provider, "openai")
        mock_openai.assert_called_once()
        mock_pplx.assert_not_called()

    @override_settings(PERPLEXITY_API_KEY="pplx-test", OPENAI_API_KEY="sk-test")
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_deep_search_uses_openai(self, mock_prompt, mock_pplx, mock_openai):
        mock_prompt.return_value = ("system", "user")
        mock_openai.return_value = self.sample_items

        items, provider = fetch_discovery_candidates(
            self.workspace, self.icp, deep_search=True
        )

        self.assertEqual(provider, "openai")
        mock_openai.assert_called_once()
        mock_pplx.assert_not_called()
        self.assertEqual(mock_openai.call_args.kwargs.get("search_context_size"), "high")

    @override_settings(
        PERPLEXITY_API_KEY="pplx-test",
        OPENAI_API_KEY="sk-test",
        DISCOVERY_PREFER_PERPLEXITY=False,
    )
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_openai_failure_does_not_wait_on_perplexity(
        self, mock_prompt, mock_pplx, mock_openai
    ):
        mock_prompt.return_value = ("system", "user")
        mock_openai.side_effect = RuntimeError("OpenAI search returned an empty response.")

        with self.assertRaises(RuntimeError) as ctx:
            fetch_discovery_candidates(self.workspace, self.icp)

        self.assertIn("empty response", str(ctx.exception))
        mock_openai.assert_called_once()
        mock_pplx.assert_not_called()

    @override_settings(
        PERPLEXITY_API_KEY="pplx-test",
        OPENAI_API_KEY="sk-test",
        DISCOVERY_PREFER_PERPLEXITY=True,
    )
    @patch("apps.events.services.event_discovery.call_openai_discovery")
    @patch("apps.events.services.event_discovery.call_perplexity_discovery")
    @patch("apps.events.services.event_discovery.build_discovery_prompt")
    def test_openai_parse_error_after_perplexity_is_runtimeerror(
        self, mock_prompt, mock_pplx, mock_openai
    ):
        mock_prompt.return_value = ("system", "user")
        mock_pplx.side_effect = RuntimeError("Perplexity quota exceeded")
        mock_openai.side_effect = RuntimeError(
            "OpenAI search returned an unusable response: No JSON array found"
        )

        with self.assertRaises(RuntimeError) as ctx:
            fetch_discovery_candidates(self.workspace, self.icp)

        self.assertIn("OpenAI fallback also failed", str(ctx.exception))
        self.assertIn("No JSON array found", str(ctx.exception))


class ProviderHttpErrorTests(SimpleTestCase):
    def test_perplexity_quota_401_message(self):
        resp = MagicMock()
        resp.status_code = 401
        resp.text = (
            '{"error":{"message":"You exceeded your current quota, add credits '
            'at https://console.perplexity.ai/project/billing.",'
            '"type":"insufficient_quota","code":401}}'
        )

        with self.assertRaises(RuntimeError) as ctx:
            _raise_provider_http_error(
                "Perplexity",
                resp,
                billing_url="https://console.perplexity.ai/project/billing",
            )

        self.assertIn("quota exceeded", str(ctx.exception).lower())
        self.assertIn("console.perplexity.ai", str(ctx.exception))


class OpenAISearchDiscoveryTests(SimpleTestCase):
    def test_openai_response_text_from_output_text(self):
        self.assertEqual(
            _openai_response_text({"output_text": '[{"event_name":"X"}]'}),
            '[{"event_name":"X"}]',
        )

    def test_openai_response_text_from_message_parts(self):
        data = {
            "output": [
                {
                    "type": "message",
                    "content": [{"type": "output_text", "text": "[1,2]"}],
                }
            ]
        }
        self.assertEqual(_openai_response_text(data), "[1,2]")

    @override_settings(
        OPENAI_API_KEY="sk-test",
        OPENAI_DISCOVERY_MODEL="gpt-5.6",
        OPENAI_DISCOVERY_SEARCH_CONTEXT="medium",
    )
    @patch("apps.events.services.event_discovery._record_openai_discovery_usage")
    @patch("apps.events.services.event_discovery.requests.post")
    def test_openai_uses_responses_web_search(self, mock_post, _mock_usage):
        mock_resp = MagicMock()
        mock_resp.ok = True
        mock_resp.json.return_value = {
            "output_text": '[{"event_name": "Summit 2026", "start_date": "2026-09-01"}]',
            "usage": {},
        }
        mock_post.return_value = mock_resp

        items = call_openai_discovery("sys", "user")

        self.assertEqual(items[0]["event_name"], "Summit 2026")
        url = mock_post.call_args.args[0]
        self.assertIn("/v1/responses", url)
        body = mock_post.call_args.kwargs["json"]
        self.assertEqual(body["tools"][0]["type"], "web_search")
        self.assertEqual(body["tools"][0]["search_context_size"], "medium")


class DiscoveredEventSearchViewTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.view = DiscoveredEventSearchView.as_view(
            authentication_classes=[],
            permission_classes=[],
        )
        self.user = MagicMock()
        self.user.is_authenticated = True
        self.user.is_anonymous = False
        self.workspace_id = "62023e36-d249-4704-9b32-31a81846f821"

    def _post(self, prompt: str, extra=None):
        body = {"prompt": prompt, "sync": True, **(extra or {})}
        request = self.factory.post(
            f"/api/v1/{self.workspace_id}/events/discovered/search/?sort=icp",
            body,
            format="json",
        )
        request.user = self.user
        return self.view(request, workspace_id=self.workspace_id)

    @override_settings(PERPLEXITY_API_KEY="pplx-test", OPENAI_API_KEY="sk-test")
    @patch("apps.events.api.discovery_views.DiscoveredEvent.objects.filter")
    @patch("apps.events.api.discovery_views.SavedDiscoveredEvent.objects.filter")
    @patch(
        "apps.events.services.directory_recommend.recommend_directory_for_workspace",
        return_value=[{"id": "dir-1", "name": "SaaStr Annual", "source": "directory"}],
    )
    @patch(
        "apps.events.api.discovery_views.event_discovery.run_prompt_discovery_for_workspace"
    )
    @patch("apps.events.api.discovery_views._membership")
    def test_search_returns_directory_when_ai_parse_fails(
        self, mock_membership, mock_ai, mock_dir, mock_saved, mock_disc
    ):
        mock_membership.return_value = MagicMock()
        mock_ai.side_effect = ValueError(
            "No JSON array found in model response: sorry"
        )
        mock_saved.return_value.values_list.return_value = []
        mock_disc.return_value.order_by.return_value = []

        response = self._post("saas events in europe")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data["directory_results"]), 1)
        self.assertEqual(response.data["directory_results"][0]["name"], "SaaStr Annual")
        self.assertTrue(response.data["ai_error"])
        mock_dir.assert_called_once()

    @override_settings(PERPLEXITY_API_KEY="", OPENAI_API_KEY="")
    @patch("apps.events.api.discovery_views.DiscoveredEvent.objects.filter")
    @patch("apps.events.api.discovery_views.SavedDiscoveredEvent.objects.filter")
    @patch(
        "apps.events.services.directory_recommend.recommend_directory_for_workspace",
        return_value=[{"id": "dir-2", "name": "Web Summit"}],
    )
    @patch(
        "apps.events.api.discovery_views.event_discovery.run_prompt_discovery_for_workspace"
    )
    @patch("apps.events.api.discovery_views._membership")
    def test_search_without_ai_keys_still_runs_vector(
        self, mock_membership, mock_ai, mock_dir, mock_saved, mock_disc
    ):
        mock_membership.return_value = MagicMock()
        mock_saved.return_value.values_list.return_value = []
        mock_disc.return_value.order_by.return_value = []

        response = self._post("web summit lisbon")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["directory_results"][0]["name"], "Web Summit")
        mock_ai.assert_not_called()
        mock_dir.assert_called_once()

    @override_settings(PERPLEXITY_API_KEY="pplx-test", OPENAI_API_KEY="sk-test")
    @patch("apps.events.api.discovery_views.DiscoveredEvent.objects.filter")
    @patch("apps.events.api.discovery_views.SavedDiscoveredEvent.objects.filter")
    @patch(
        "apps.events.services.directory_recommend.recommend_directory_for_workspace"
    )
    @patch(
        "apps.events.api.discovery_views.event_discovery.run_prompt_discovery_for_workspace",
        return_value={
            "created": 0,
            "updated": 0,
            "matched_ids": [],
            "provider": "openai",
        },
    )
    @patch("apps.events.api.discovery_views._membership")
    def test_search_can_skip_directory_for_ai_only(
        self, mock_membership, mock_ai, mock_dir, mock_saved, mock_disc
    ):
        mock_membership.return_value = MagicMock()
        mock_saved.return_value.values_list.return_value = []
        mock_disc.return_value.order_by.return_value = []

        response = self._post(
            "saas events in europe", extra={"include_directory": False}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["directory_results"], [])
        mock_dir.assert_not_called()
        mock_ai.assert_called_once()
