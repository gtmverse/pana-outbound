"""Tests for open/click link wrapping and redirect sanitization."""

from django.test import SimpleTestCase

from apps.email_campaigns.services.unsubscribe import (
    sanitize_click_redirect,
    wrap_tracked_links,
)


class LinkWrappingTests(SimpleTestCase):
    def test_wraps_http_links(self):
        html = '<p><a href="https://example.com/path">Go</a></p>'
        out = wrap_tracked_links(html, 'tok123')
        self.assertIn('/api/v1/email-tracking/click/tok123/', out)
        self.assertIn('url=', out)
        self.assertIn('example.com', out)

    def test_skips_mailto_and_hash(self):
        html = '<a href="mailto:a@b.com">m</a><a href="#section">s</a>'
        out = wrap_tracked_links(html, 'tok')
        self.assertEqual(out, html)

    def test_skips_unsubscribe_url(self):
        unsub = 'https://api.example.com/api/v1/unsubscribe/ws/tok/'
        html = f'<a href="{unsub}?email=a@b.com">Unsub</a>'
        out = wrap_tracked_links(html, 'tok', unsubscribe_url=unsub)
        self.assertNotIn('email-tracking/click', out)

    def test_sanitize_allows_https(self):
        self.assertEqual(
            sanitize_click_redirect('https://example.com/x'),
            'https://example.com/x',
        )

    def test_sanitize_blocks_javascript(self):
        self.assertIsNone(sanitize_click_redirect('javascript:alert(1)'))
        self.assertIsNone(sanitize_click_redirect('/relative'))
