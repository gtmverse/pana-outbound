from django.test import SimpleTestCase, override_settings
from types import SimpleNamespace

from common.frontend_origin import (
    individual_frontend_origin,
    is_allowlisted_return_origin,
    origin_for_plan_segment,
    origin_for_user,
    origin_for_workspace,
    team_frontend_origin,
)


@override_settings(
    APP_DOMAIN="https://events.pana.space",
    FRONTEND_URL="https://events.pana.space",
    INDIVIDUAL_FRONTEND_URL="https://olai.pana.space",
)
class FrontendOriginTests(SimpleTestCase):
    def test_team_and_individual_origins(self):
        self.assertEqual(team_frontend_origin(), "https://events.pana.space")
        self.assertEqual(individual_frontend_origin(), "https://olai.pana.space")

    def test_origin_for_plan_segment(self):
        self.assertEqual(
            origin_for_plan_segment("individual"),
            "https://olai.pana.space",
        )
        self.assertEqual(
            origin_for_plan_segment("team"),
            "https://events.pana.space",
        )

    def test_origin_for_workspace_uses_metadata(self):
        ws = SimpleNamespace(
            metadata={"plan_segment": "individual"},
            plan_segment="individual",
        )
        self.assertEqual(origin_for_workspace(ws), "https://olai.pana.space")

    def test_origin_for_user_prefers_user_metadata(self):
        user = SimpleNamespace(metadata={"plan_segment": "individual"})
        self.assertEqual(origin_for_user(user), "https://olai.pana.space")

    def test_allowlisted_return_origin(self):
        self.assertTrue(is_allowlisted_return_origin("https://olai.pana.space"))
        self.assertTrue(is_allowlisted_return_origin("https://events.pana.space/"))
        self.assertFalse(is_allowlisted_return_origin("https://evil.example"))


@override_settings(
    APP_DOMAIN="https://events.pana.space",
    FRONTEND_URL="https://events.pana.space",
    INDIVIDUAL_FRONTEND_URL="",
)
class FrontendOriginFallbackTests(SimpleTestCase):
    def test_individual_falls_back_to_team_when_unset(self):
        self.assertEqual(individual_frontend_origin(), "https://events.pana.space")
