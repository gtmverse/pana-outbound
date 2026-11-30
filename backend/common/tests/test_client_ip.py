"""Tests for proxy-aware client IP extraction."""

from django.test import RequestFactory, SimpleTestCase, override_settings

from common.utils import get_client_ip


@override_settings(
    IPWARE_META_PRECEDENCE_ORDER=("HTTP_X_FORWARDED_FOR", "REMOTE_ADDR"),
    IPWARE_TRUSTED_PROXY_COUNT=1,
)
class GetClientIpTests(SimpleTestCase):
    def setUp(self):
        self.factory = RequestFactory()

    def test_ignores_spoofed_leftmost_xff_with_trusted_proxy(self):
        request = self.factory.get("/")
        request.META["HTTP_X_FORWARDED_FOR"] = "1.2.3.4, 203.0.113.10"
        request.META["REMOTE_ADDR"] = "10.0.0.1"

        self.assertEqual(get_client_ip(request), "203.0.113.10")

    def test_falls_back_to_remote_addr_without_xff(self):
        request = self.factory.get("/")
        request.META["REMOTE_ADDR"] = "203.0.113.55"

        self.assertEqual(get_client_ip(request), "203.0.113.55")

    def test_returns_none_when_no_ip(self):
        request = self.factory.get("/")
        request.META.pop("REMOTE_ADDR", None)

        self.assertIsNone(get_client_ip(request))
