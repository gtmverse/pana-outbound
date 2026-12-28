"""The company logo is taken from the site's own icon links while it is read."""

from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from apps.outbound.services import sandbox
from apps.outbound.services.website import fetch_site_text, find_logo_url

BASE = "https://acme.io"


class FindLogoTests(SimpleTestCase):
    def test_prefers_apple_touch_icon_then_svg_then_sized(self):
        html = """
        <link rel="icon" href="/favicon-32.png" sizes="32x32">
        <link rel="icon" type="image/svg+xml" href="/logo.svg">
        <link rel="apple-touch-icon" sizes="180x180" href="/apple.png">
        """
        self.assertEqual(find_logo_url(html, BASE), "https://acme.io/apple.png")
        self.assertEqual(find_logo_url(html.replace("apple-touch-icon", "x"), BASE), "https://acme.io/logo.svg")

    def test_larger_icon_wins_and_relative_paths_resolve(self):
        html = '<link rel="shortcut icon" href="img/16.png" sizes="16x16"><link rel="icon" href="img/192.png" sizes="192x192">'
        self.assertEqual(find_logo_url(html, BASE), "https://acme.io/img/192.png")

    def test_falls_back_to_favicon_and_skips_data_uris(self):
        self.assertEqual(find_logo_url('<link rel="icon" href="data:image/png;base64,xx">', BASE), "https://acme.io/favicon.ico")
        self.assertEqual(find_logo_url("<p>no icons</p>", BASE), "https://acme.io/favicon.ico")

    def test_fetch_fills_meta(self):
        home = '<html><head><link rel="apple-touch-icon" href="/a.png"></head><body>' + "Words " * 80 + "</body></html>"
        meta: dict = {}
        with patch("apps.outbound.services.website._get", return_value=home), \
                patch("apps.outbound.services.website.block_reason", return_value=""):
            fetch_site_text(BASE, meta=meta)
        self.assertEqual(meta["logo_url"], "https://acme.io/a.png")


class SandboxSummaryTests(SimpleTestCase):
    def test_crawl_markers_are_not_in_the_summary(self):
        text = "[Page] https://getlink.in\n# Getlink — Online portfolio app. Share one verified link."
        analysis = sandbox.analyze_company("https://getlink.in", text)
        self.assertNotIn("[Page]", analysis.summary)
        self.assertNotIn("https://", analysis.summary)


@override_settings(CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}})
class SiteIconsTests(SimpleTestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()

    def test_reads_the_page_once_and_caches(self):
        from apps.outbound.services import website

        home = '<link rel="apple-touch-icon" href="/touch.png">'
        with patch("apps.outbound.services.website._get", return_value=home) as get, \
                patch("apps.outbound.services.website.block_reason", return_value=""):
            self.assertEqual(website.site_icons(["acme.io", "acme.io"]), {"acme.io": "https://acme.io/touch.png"})
            self.assertEqual(website.site_icon("acme.io"), "https://acme.io/touch.png")
        self.assertEqual(get.call_count, 1)

    def test_unreachable_or_blocked_site_has_no_icon(self):
        from apps.outbound.services import website

        with patch("apps.outbound.services.website._get", side_effect=OSError("down")), \
                patch("apps.outbound.services.website.block_reason", return_value=""):
            self.assertEqual(website.site_icon("down.io"), "")
        self.assertEqual(website.site_icon("localhost"), "")
