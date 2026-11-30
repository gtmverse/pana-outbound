"""Tests for GeoIP helpers."""

from django.test import SimpleTestCase

from common.geoip import anonymize_ip, resolve_ip_geo


class AnonymizeIpTests(SimpleTestCase):
    def test_ipv4_zeros_last_octet(self):
        self.assertEqual(anonymize_ip("203.0.113.45"), "203.0.113.0")

    def test_ipv6_truncates_to_48_bits(self):
        result = anonymize_ip("2001:db8:85a3::8a2e:370:7334")
        self.assertTrue(result.startswith("2001:db8:85a3:"))

    def test_private_ip_returns_anonymized_private(self):
        self.assertEqual(anonymize_ip("192.168.1.42"), "192.168.1.0")

    def test_invalid_returns_none(self):
        self.assertIsNone(anonymize_ip("not-an-ip"))


class ResolveIpGeoTests(SimpleTestCase):
    def test_private_ip_returns_empty_geo(self):
        self.assertEqual(
            resolve_ip_geo("127.0.0.1"),
            {"city": "", "state": "", "country": ""},
        )

    def test_invalid_ip_returns_empty_geo(self):
        self.assertEqual(
            resolve_ip_geo("bad"),
            {"city": "", "state": "", "country": ""},
        )

    def test_missing_db_returns_empty_geo(self):
        self.assertEqual(
            resolve_ip_geo("8.8.8.8"),
            {"city": "", "state": "", "country": ""},
        )
