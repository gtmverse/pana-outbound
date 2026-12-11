from django.test import SimpleTestCase, override_settings

from common.frontend_origin import (
    app_frontend_origin,
    is_allowlisted_return_origin,
    origin_for_workspace,
)


@override_settings(
    APP_DOMAIN="https://app.example.test",
    FRONTEND_URL="https://app.example.test",
)
class FrontendOriginTests(SimpleTestCase):
    def test_app_origin(self):
        self.assertEqual(app_frontend_origin(), "https://app.example.test")

    def test_origin_for_workspace_is_app_origin(self):
        self.assertEqual(origin_for_workspace(object()), "https://app.example.test")

    def test_allowlisted_return_origin(self):
        self.assertTrue(is_allowlisted_return_origin("https://app.example.test/"))
        self.assertFalse(is_allowlisted_return_origin("https://evil.example.test"))
        self.assertFalse(is_allowlisted_return_origin(""))
